#!/usr/bin/env python3
"""
Video transcription script using faster-whisper with chunked processing support.
Supports large files (5GB+) by processing in configurable time-based chunks.
"""

import sys
import os
import json
import argparse
import subprocess
import tempfile
import time
import warnings
from pathlib import Path

# Force unbuffered output for real-time progress
os.environ['PYTHONUNBUFFERED'] = '1'

# Suppress pkg_resources deprecation warning from ctranslate2
warnings.filterwarnings("ignore", message="pkg_resources is deprecated", category=UserWarning)

# Fix Unicode output on Windows
if sys.platform == 'win32':
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    sys.stderr.reconfigure(encoding='utf-8', errors='replace')

def safe_print(*args, **kwargs):
    """Print with Unicode error handling and flush"""
    kwargs['flush'] = True  # Always flush for real-time output
    try:
        print(*args, **kwargs)
    except UnicodeEncodeError:
        # Fallback: encode with replacement
        text = ' '.join(str(arg) for arg in args)
        print(text.encode('ascii', errors='replace').decode('ascii'), **kwargs)

def get_video_duration(video_path, ffprobe_path='ffprobe'):
    """Get video duration in seconds using ffprobe"""
    try:
        result = subprocess.run([
            ffprobe_path, '-v', 'error',
            '-show_entries', 'format=duration',
            '-of', 'json', video_path
        ], capture_output=True, text=True)
        
        data = json.loads(result.stdout)
        return float(data['format']['duration'])
    except Exception as e:
        safe_print(f"Warning: Could not get duration: {e}")
        return None

def extract_audio_chunk(video_path, output_path, start_time, duration, ffmpeg_path='ffmpeg'):
    """Extract a chunk of audio from video using FFmpeg"""
    cmd = [
        ffmpeg_path, '-y',
        '-ss', str(start_time),
        '-i', video_path,
        '-t', str(duration),
        '-vn',  # No video
        '-acodec', 'pcm_s16le',
        '-ar', '16000',  # 16kHz for Whisper
        '-ac', '1',  # Mono
        output_path
    ]
    
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        safe_print(f"FFmpeg error: {result.stderr}")
        return False
    return True

def format_time(seconds):
    """Format seconds as HH:MM:SS"""
    h = int(seconds // 3600)
    m = int((seconds % 3600) // 60)
    s = int(seconds % 60)
    if h > 0:
        return f"{h}:{m:02d}:{s:02d}"
    return f"{m}:{s:02d}"

def transcribe_chunk(model, audio_path, time_offset=0, vad_filter=True, vad_params=None):
    """Transcribe a single audio chunk and return segments with adjusted timestamps"""
    segments_list = []
    
    # Default VAD parameters - less aggressive to catch more speech
    default_vad_params = {
        "threshold": 0.3,           # Lower = more sensitive (default 0.5)
        "min_speech_duration_ms": 100,  # Shorter minimum speech
        "min_silence_duration_ms": 300,  # Shorter silence gaps
        "speech_pad_ms": 200        # Padding around speech
    }
    
    if vad_params:
        default_vad_params.update(vad_params)
    
    transcribe_kwargs = {
        "beam_size": 5,
        "word_timestamps": True,
        "vad_filter": vad_filter
    }
    
    if vad_filter:
        transcribe_kwargs["vad_parameters"] = default_vad_params
    
    segments, info = model.transcribe(audio_path, **transcribe_kwargs)
    
    for segment in segments:
        seg_data = {
            "start": segment.start + time_offset,
            "end": segment.end + time_offset,
            "text": segment.text
        }
        
        if segment.words:
            seg_data["words"] = [{
                "word": w.word,
                "start": w.start + time_offset,
                "end": w.end + time_offset,
                "probability": w.probability
            } for w in segment.words]
        
        segments_list.append(seg_data)
    
    return segments_list, info

def save_partial_results(output_path, segments, metadata):
    """Save partial results for resume capability"""
    partial_path = output_path.replace('.json', '.partial.json')
    data = {
        "metadata": metadata,
        "segments": segments
    }
    with open(partial_path, 'w', encoding='utf-8') as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
    return partial_path

def load_partial_results(output_path):
    """Load partial results if they exist"""
    partial_path = output_path.replace('.json', '.partial.json')
    if os.path.exists(partial_path):
        try:
            with open(partial_path, 'r', encoding='utf-8') as f:
                return json.load(f)
        except:
            pass
    return None

def merge_overlapping_segments(segments, overlap_tolerance=0.5):
    """
    Merge segments from overlapping chunks, removing duplicates.
    
    Args:
        segments: List of segments (may contain duplicates from overlap regions)
        overlap_tolerance: Max time difference to consider segments as duplicates
    
    Returns:
        Deduplicated and merged segment list
    """
    if not segments:
        return segments
    
    # Sort by start time
    sorted_segs = sorted(segments, key=lambda s: s['start'])
    merged = [sorted_segs[0]]
    
    for seg in sorted_segs[1:]:
        last = merged[-1]
        
        # Check if this segment overlaps/duplicates the last one
        time_overlap = abs(seg['start'] - last['start']) < overlap_tolerance
        text_similar = seg.get('text', '').strip() == last.get('text', '').strip()
        
        if time_overlap and text_similar:
            # Duplicate from overlap region - keep the one with higher word probability
            if seg.get('words') and last.get('words'):
                seg_prob = sum(w.get('probability', 0) for w in seg['words']) / len(seg['words'])
                last_prob = sum(w.get('probability', 0) for w in last['words']) / len(last['words'])
                if seg_prob > last_prob:
                    merged[-1] = seg  # Replace with higher quality version
            continue
        
        # Check if segments should be merged (very close together, same speaker likely)
        if seg['start'] - last['end'] < 0.1 and seg['start'] >= last['end']:
            # Merge adjacent segments if gap is tiny
            pass  # Keep as separate for now - better for clip selection
        
        merged.append(seg)
    
    return merged

def transcribe_file_chunked(video_path, output_path, model, chunk_minutes=30, 
                           overlap_seconds=15, vad_filter=True, vad_params=None,
                           ffmpeg_path='ffmpeg', ffprobe_path='ffprobe', resume=True):
    """
    Transcribe a video file in chunks for memory efficiency.
    
    Args:
        video_path: Path to video file
        output_path: Path for JSON output
        model: Loaded Whisper model
        chunk_minutes: Size of each chunk in minutes
        overlap_seconds: Seconds of overlap between chunks (prevents cut-off words)
        vad_filter: Whether to use voice activity detection
        vad_params: Custom VAD parameters dict
        ffmpeg_path: Path to FFmpeg executable
        ffprobe_path: Path to FFprobe executable
        resume: Whether to resume from partial results
    """
    chunk_seconds = chunk_minutes * 60
    
    # Get video duration
    duration = get_video_duration(video_path, ffprobe_path)
    if duration is None:
        safe_print("Error: Could not determine video duration")
        return None
    
    safe_print(f"Video duration: {format_time(duration)}")
    safe_print(f"Chunk size: {chunk_minutes} minutes (with {overlap_seconds}s overlap)")
    safe_print(f"VAD filter: {'enabled' if vad_filter else 'disabled'}")
    
    num_chunks = int(duration // chunk_seconds) + (1 if duration % chunk_seconds > 0 else 0)
    safe_print(f"Total chunks: {num_chunks}")
    
    all_segments = []
    detected_language = None
    start_chunk = 0
    
    # Check for partial results to resume
    if resume:
        partial = load_partial_results(output_path)
        if partial:
            all_segments = partial.get('segments', [])
            metadata = partial.get('metadata', {})
            start_chunk = metadata.get('completed_chunks', 0)
            detected_language = metadata.get('language')
            if start_chunk > 0:
                safe_print(f"Resuming from chunk {start_chunk + 1}/{num_chunks}")
    
    start_time_total = time.time()
    
    with tempfile.TemporaryDirectory() as temp_dir:
        for chunk_idx in range(start_chunk, num_chunks):
            # Calculate chunk boundaries with overlap
            # First chunk starts at 0, subsequent chunks start earlier by overlap_seconds
            if chunk_idx == 0:
                chunk_start = 0
            else:
                chunk_start = chunk_idx * chunk_seconds - overlap_seconds
            
            # Extend chunk duration to include overlap (except for last chunk)
            chunk_end = min((chunk_idx + 1) * chunk_seconds, duration)
            chunk_duration = chunk_end - chunk_start
            
            safe_print(f"\n--- Chunk {chunk_idx + 1}/{num_chunks} ---")
            safe_print(f"Time range: {format_time(chunk_start)} - {format_time(chunk_end)}")
            
            # Extract audio chunk
            audio_path = os.path.join(temp_dir, f"chunk_{chunk_idx}.wav")
            safe_print("Extracting audio...")
            
            if not extract_audio_chunk(video_path, audio_path, chunk_start, chunk_duration, ffmpeg_path):
                safe_print(f"Error extracting chunk {chunk_idx + 1}")
                continue
            
            # Transcribe chunk
            safe_print("Transcribing...")
            chunk_start_time = time.time()
            
            try:
                segments, info = transcribe_chunk(
                    model, audio_path, 
                    time_offset=chunk_start,
                    vad_filter=vad_filter,
                    vad_params=vad_params
                )
                
                if detected_language is None:
                    detected_language = info.language
                    safe_print(f"Detected language: {detected_language}")
                
                all_segments.extend(segments)
                
                chunk_time = time.time() - chunk_start_time
                safe_print(f"Chunk completed in {chunk_time:.1f}s ({len(segments)} segments)")
                
                # Calculate and show progress
                progress = (chunk_idx + 1) / num_chunks * 100
                elapsed = time.time() - start_time_total
                eta = (elapsed / (chunk_idx + 1 - start_chunk)) * (num_chunks - chunk_idx - 1) if chunk_idx > start_chunk else 0
                safe_print(f"Progress: {progress:.1f}% | ETA: {format_time(eta)}")
                
                # Save partial results
                save_partial_results(output_path, all_segments, {
                    'completed_chunks': chunk_idx + 1,
                    'total_chunks': num_chunks,
                    'language': detected_language,
                    'duration': duration
                })
                
            except Exception as e:
                safe_print(f"Error transcribing chunk {chunk_idx + 1}: {e}")
                continue
            
            # Clean up chunk file
            try:
                os.remove(audio_path)
            except:
                pass
    
    # Merge overlapping segments from chunk boundaries
    if overlap_seconds > 0:
        safe_print(f"\nMerging overlapping segments...")
        original_count = len(all_segments)
        all_segments = merge_overlapping_segments(all_segments, overlap_tolerance=0.5)
        safe_print(f"Merged {original_count - len(all_segments)} duplicate segments")
    
    # Build final output
    output = {
        "video_file": os.path.basename(video_path),
        "duration": duration,
        "language": detected_language,
        "segments": all_segments,
        "processing_mode": "chunked",
        "chunk_size_minutes": chunk_minutes,
        "overlap_seconds": overlap_seconds
    }
    
    # Save final output
    with open(output_path, 'w', encoding='utf-8') as f:
        json.dump(output, f, indent=2, ensure_ascii=False)
    
    # Remove partial file
    partial_path = output_path.replace('.json', '.partial.json')
    if os.path.exists(partial_path):
        os.remove(partial_path)
    
    total_time = time.time() - start_time_total
    safe_print(f"\nTranscription complete!")
    safe_print(f"Total time: {format_time(total_time)}")
    safe_print(f"Total segments: {len(all_segments)}")
    
    return output

def transcribe_file_standard(video_path, output_path, model, vad_filter=True, vad_params=None):
    """Standard (non-chunked) transcription for shorter videos"""
    safe_print("Using standard transcription mode...")
    safe_print(f"VAD filter: {'enabled' if vad_filter else 'disabled'}")
    
    # Build transcribe kwargs
    transcribe_kwargs = {
        "beam_size": 5,
        "word_timestamps": True,
        "vad_filter": vad_filter
    }
    
    if vad_filter and vad_params:
        default_vad_params = {
            "threshold": 0.3,
            "min_speech_duration_ms": 100,
            "min_silence_duration_ms": 300,
            "speech_pad_ms": 200
        }
        default_vad_params.update(vad_params)
        transcribe_kwargs["vad_parameters"] = default_vad_params
    
    segments, info = model.transcribe(video_path, **transcribe_kwargs)
    
    safe_print(f"Detected language: {info.language} (probability: {info.language_probability:.2f})")
    
    # Get duration
    duration_str = format_time(info.duration) if hasattr(info, 'duration') else "Unknown"
    safe_print(f"Duration: {duration_str}")
    
    segments_list = []
    for segment in segments:
        seg_data = {
            "start": segment.start,
            "end": segment.end,
            "text": segment.text
        }
        
        if segment.words:
            seg_data["words"] = [{
                "word": w.word,
                "start": w.start,
                "end": w.end,
                "probability": w.probability
            } for w in segment.words]
        
        segments_list.append(seg_data)
        
        # Progress output
        timestamp = format_time(segment.start)
        text_preview = segment.text[:60] + "..." if len(segment.text) > 60 else segment.text
        safe_print(f"[{timestamp}] {text_preview}")
    
    output = {
        "video_file": os.path.basename(video_path),
        "duration": info.duration if hasattr(info, 'duration') else None,
        "language": info.language,
        "segments": segments_list,
        "processing_mode": "standard"
    }
    
    with open(output_path, 'w', encoding='utf-8') as f:
        json.dump(output, f, indent=2, ensure_ascii=False)
    
    safe_print(f"\nTranscription saved to: {output_path}")
    return output

def main():
    parser = argparse.ArgumentParser(description='Transcribe video files using Whisper')
    parser.add_argument('video_dir', nargs='?', help='Directory containing video files (batch mode)')
    parser.add_argument('output_dir', nargs='?', help='Directory for output JSON files (batch mode)')
    parser.add_argument('--file', help='Single video file to transcribe (server mode)')
    parser.add_argument('--model', default='large-v3', help='Whisper model size (default: large-v3)')
    parser.add_argument('--device', default='cuda', help='Device to use (cuda/cpu)')
    parser.add_argument('--chunk', type=int, default=0, 
                       help='Process in N-minute chunks (recommended: 30 for long videos, 0 for auto)')
    parser.add_argument('--overlap', type=int, default=15,
                       help='Seconds of overlap between chunks to prevent cut-off words (default: 15)')
    parser.add_argument('--auto-chunk-threshold', type=int, default=120,
                       help='Auto-enable chunking for videos longer than N minutes (default: 120)')
    parser.add_argument('--no-resume', action='store_true',
                       help='Do not resume from partial results')
    parser.add_argument('--no-vad', action='store_true',
                       help='Disable VAD filter (captures more audio, including silence/music)')
    parser.add_argument('--vad-threshold', type=float, default=0.3,
                       help='VAD sensitivity threshold 0.0-1.0 (lower = more sensitive, default: 0.3)')
    parser.add_argument('--ffmpeg', default='ffmpeg', help='Path to FFmpeg executable')
    parser.add_argument('--ffprobe', default='ffprobe', help='Path to FFprobe executable')
    
    args = parser.parse_args()
    
    # Import faster-whisper
    try:
        from faster_whisper import WhisperModel
    except ImportError:
        safe_print("Error: faster-whisper not installed. Run: pip install faster-whisper")
        sys.exit(1)
    
    # Load model
    safe_print(f"Loading Whisper model: {args.model}")
    safe_print(f"Device: {args.device}")
    
    try:
        model = WhisperModel(args.model, device=args.device, compute_type="float16" if args.device == "cuda" else "int8")
        safe_print("Model loaded successfully!")
    except Exception as e:
        safe_print(f"Error loading model: {e}")
        sys.exit(1)
    
    # Determine mode: single file or batch directory
    if args.file:
        # Single file mode (called from server)
        script_dir = Path(__file__).parent.parent
        video_path = script_dir / 'videos' / args.file
        output_path = script_dir / 'transcripts' / (Path(args.file).stem + '.json')
        output_path.parent.mkdir(parents=True, exist_ok=True)
        
        if not video_path.exists():
            safe_print(f"Error: Video file not found: {video_path}")
            sys.exit(1)
        
        video_files = [(video_path, output_path)]
    elif args.video_dir and args.output_dir:
        # Batch directory mode
        video_dir = Path(args.video_dir)
        output_dir = Path(args.output_dir)
        output_dir.mkdir(parents=True, exist_ok=True)
        
        video_extensions = {'.mp4', '.mkv', '.avi', '.mov', '.webm', '.flv', '.wmv'}
        video_files = [(f, output_dir / f"{f.stem}.json") for f in video_dir.iterdir() 
                      if f.suffix.lower() in video_extensions]
        
        if not video_files:
            safe_print("No video files found!")
            sys.exit(1)
    else:
        safe_print("Error: Provide either --file for single file or video_dir output_dir for batch mode")
        sys.exit(1)
    
    safe_print(f"\nProcessing {len(video_files)} video file(s)\n")
    
    # Prepare VAD parameters
    vad_filter = not args.no_vad
    vad_params = {"threshold": args.vad_threshold} if vad_filter else None
    
    for video_file, output_file in video_files:
        safe_print("=" * 60)
        safe_print(f"Transcribing: {video_file.name}")
        safe_print("=" * 60)
        
        # Check if already transcribed (skip in batch mode only)
        if not args.file and output_file.exists():
            safe_print(f"Skipping (already exists): {output_file.name}")
            continue
        
        try:
            # Determine if we should use chunked mode
            chunk_minutes = args.chunk
            
            if chunk_minutes == 0:
                # Auto-detect based on video duration
                duration = get_video_duration(str(video_file), args.ffprobe)
                if duration and duration > args.auto_chunk_threshold * 60:
                    chunk_minutes = 30  # Default chunk size for long videos
                    safe_print(f"Video is {format_time(duration)} - auto-enabling chunked mode (30 min chunks)")
            
            if chunk_minutes > 0:
                # Chunked transcription
                transcribe_file_chunked(
                    str(video_file),
                    str(output_file),
                    model,
                    chunk_minutes=chunk_minutes,
                    overlap_seconds=args.overlap,
                    vad_filter=vad_filter,
                    vad_params=vad_params,
                    ffmpeg_path=args.ffmpeg,
                    ffprobe_path=args.ffprobe,
                    resume=not args.no_resume
                )
            else:
                # Standard transcription
                transcribe_file_standard(str(video_file), str(output_file), model,
                                        vad_filter=vad_filter, vad_params=vad_params)
                
        except Exception as e:
            safe_print(f"Error transcribing {video_file.name}: {e}")
            import traceback
            traceback.print_exc()
            continue
    
    safe_print("\nAll transcriptions complete!")

if __name__ == "__main__":
    main()