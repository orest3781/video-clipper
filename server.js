require('dotenv').config();
const express = require('express');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { spawn, execSync } = require('child_process');

const app = express();
const PORT = process.env.PORT || 3000;

// FFmpeg path - adjust for your system
const FFMPEG_PATH = process.env.FFMPEG_PATH || 'S:\\ffmpeg\\bin\\ffmpeg.exe';
const FFPROBE_PATH = process.env.FFPROBE_PATH || 'S:\\ffmpeg\\bin\\ffprobe.exe';

// Check for Python availability
let pythonAvailable = false;
let pythonCommand = 'python';

// Try specific Python paths first (Windows)
const pythonPaths = [
  path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Python', 'Python311', 'python.exe'),
  path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Python', 'Python310', 'python.exe'),
  'python3',
  'python'
];

for (const pyPath of pythonPaths) {
  try {
    execSync(`"${pyPath}" --version`, { stdio: 'ignore' });
    pythonAvailable = true;
    pythonCommand = pyPath;
    console.log(`✓ Python found: ${pyPath}`);
    break;
  } catch {
    // Try next path
  }
}

if (!pythonAvailable) {
  console.log('⚠️  Python not found - Whisper transcription will be unavailable');
  console.log('   Install Python or use OpenAI Whisper API instead');
}

// Directories
const VIDEOS_DIR = path.join(__dirname, 'videos');
const EXPORTS_DIR = path.join(__dirname, 'exports');
const TRANSCRIPTS_DIR = path.join(__dirname, 'transcripts');
const TOPICS_DIR = path.join(__dirname, 'topics');

// Ensure directories exist
[VIDEOS_DIR, EXPORTS_DIR, TRANSCRIPTS_DIR, TOPICS_DIR].forEach(dir => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

// Middleware
app.use(express.json({ limit: '50mb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/exports', express.static(EXPORTS_DIR));

// Video streaming with range request support (for large files)
app.get('/videos/:filename', (req, res) => {
  const filename = req.params.filename;
  const filePath = path.join(VIDEOS_DIR, filename);
  
  // Security: prevent directory traversal
  if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
    return res.status(400).send('Invalid filename');
  }
  
  if (!fs.existsSync(filePath)) {
    return res.status(404).send('Video not found');
  }
  
  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const range = req.headers.range;
  
  // Determine content type
  const ext = path.extname(filename).toLowerCase();
  const mimeTypes = {
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.mkv': 'video/x-matroska',
    '.mov': 'video/quicktime',
    '.avi': 'video/x-msvideo'
  };
  const contentType = mimeTypes[ext] || 'video/mp4';
  
  if (range) {
    // Handle range request for seeking in large videos
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
    const chunkSize = (end - start) + 1;
    
    // Limit chunk size to 10MB for better streaming
    const maxChunk = 10 * 1024 * 1024;
    const actualEnd = Math.min(start + maxChunk - 1, end);
    const actualChunkSize = (actualEnd - start) + 1;
    
    const file = fs.createReadStream(filePath, { start, end: actualEnd });
    
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${actualEnd}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': actualChunkSize,
      'Content-Type': contentType,
    });
    
    file.pipe(res);
  } else {
    // No range request - send headers for range support
    res.writeHead(200, {
      'Content-Length': fileSize,
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes',
    });
    
    fs.createReadStream(filePath).pipe(res);
  }
});

// Sanitize filename to kebab-case
function sanitizeFilename(filename) {
  const ext = path.extname(filename).toLowerCase();
  let name = path.basename(filename, path.extname(filename));
  
  // Remove emojis and special unicode characters
  name = name.replace(/[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F1E0}-\u{1F1FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu, '');
  
  // Replace common separators with hyphens
  name = name.replace(/[\s_\.]+/g, '-');
  
  // Remove any character that's not alphanumeric, hyphen, or parentheses
  name = name.replace(/[^a-zA-Z0-9\-()]/g, '');
  
  // Replace multiple hyphens with single
  name = name.replace(/-+/g, '-');
  
  // Remove leading/trailing hyphens
  name = name.replace(/^-+|-+$/g, '');
  
  // Convert to lowercase
  name = name.toLowerCase();
  
  // Ensure we have a valid name
  if (!name) {
    name = 'video-' + Date.now();
  }
  
  return name + ext;
}

// Check if filename needs sanitization
function needsSanitization(filename) {
  return filename !== sanitizeFilename(filename);
}

// Rename files in videos folder to kebab-case
function sanitizeVideoFiles() {
  const videoExtensions = ['.mp4', '.webm', '.mkv', '.mov', '.avi'];
  const files = fs.readdirSync(VIDEOS_DIR)
    .filter(f => videoExtensions.includes(path.extname(f).toLowerCase()));
  
  const renamed = [];
  
  for (const file of files) {
    if (needsSanitization(file)) {
      const oldPath = path.join(VIDEOS_DIR, file);
      let newName = sanitizeFilename(file);
      let newPath = path.join(VIDEOS_DIR, newName);
      
      // Handle name conflicts by adding a number suffix
      let counter = 1;
      while (fs.existsSync(newPath) && newPath !== oldPath) {
        const ext = path.extname(newName);
        const base = path.basename(newName, ext);
        newName = `${base}-${counter}${ext}`;
        newPath = path.join(VIDEOS_DIR, newName);
        counter++;
      }
      
      if (oldPath !== newPath) {
        try {
          fs.renameSync(oldPath, newPath);
          renamed.push({ old: file, new: newName });
          console.log(`Renamed: ${file} → ${newName}`);
          
          // Also rename associated transcript if it exists
          const oldTranscript = path.join(TRANSCRIPTS_DIR, file.replace(/\.[^.]+$/, '.json'));
          const newTranscript = path.join(TRANSCRIPTS_DIR, newName.replace(/\.[^.]+$/, '.json'));
          if (fs.existsSync(oldTranscript) && !fs.existsSync(newTranscript)) {
            fs.renameSync(oldTranscript, newTranscript);
            console.log(`Renamed transcript: ${path.basename(oldTranscript)} → ${path.basename(newTranscript)}`);
          }
          
          // Also rename associated topics if it exists
          const oldTopics = path.join(TOPICS_DIR, file.replace(/\.[^.]+$/, '.json'));
          const newTopics = path.join(TOPICS_DIR, newName.replace(/\.[^.]+$/, '.json'));
          if (fs.existsSync(oldTopics) && !fs.existsSync(newTopics)) {
            fs.renameSync(oldTopics, newTopics);
            console.log(`Renamed topics: ${path.basename(oldTopics)} → ${path.basename(newTopics)}`);
          }
        } catch (e) {
          console.error(`Failed to rename ${file}: ${e.message}`);
        }
      }
    }
  }
  
  return renamed;
}

// Auto-rename files on startup
console.log('Checking for files that need renaming...');
const renamedOnStartup = sanitizeVideoFiles();
if (renamedOnStartup.length > 0) {
  console.log(`Renamed ${renamedOnStartup.length} file(s) to kebab-case`);
} else {
  console.log('All filenames are already sanitized');
}

// File upload config (increased limits for large files - supports 20GB+)
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, VIDEOS_DIR),
  filename: (req, file, cb) => cb(null, sanitizeFilename(file.originalname))
});
const upload = multer({ 
  storage,
  limits: {
    fileSize: 50 * 1024 * 1024 * 1024, // 50GB max file size
    fieldSize: 50 * 1024 * 1024 * 1024
  },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (['.mp4', '.webm', '.mkv', '.mov', '.avi'].includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Only video files are allowed'));
    }
  }
});

// Get video metadata using ffprobe
function getVideoMetadata(filePath) {
  return new Promise((resolve, reject) => {
    const args = [
      '-v', 'quiet',
      '-print_format', 'json',
      '-show_format',
      '-show_streams',
      filePath
    ];
    
    const ffprobe = spawn(FFPROBE_PATH, args);
    let output = '';
    let error = '';
    
    ffprobe.stdout.on('data', data => output += data);
    ffprobe.stderr.on('data', data => error += data);
    
    ffprobe.on('close', code => {
      if (code === 0) {
        try {
          resolve(JSON.parse(output));
        } catch (e) {
          reject(new Error('Failed to parse ffprobe output'));
        }
      } else {
        reject(new Error(error || 'ffprobe failed'));
      }
    });
  });
}

// API: List videos
app.get('/api/videos', async (req, res) => {
  try {
    const files = fs.readdirSync(VIDEOS_DIR)
      .filter(f => ['.mp4', '.webm', '.mkv', '.mov', '.avi'].includes(path.extname(f).toLowerCase()));
    
    const videos = await Promise.all(files.map(async filename => {
      const filePath = path.join(VIDEOS_DIR, filename);
      const stats = fs.statSync(filePath);
      
      let duration = 0;
      try {
        const metadata = await getVideoMetadata(filePath);
        duration = parseFloat(metadata.format?.duration || 0);
      } catch (e) {
        console.error(`Failed to get metadata for ${filename}:`, e.message);
      }
      
      return {
        filename,
        size: stats.size,
        duration,
        modified: stats.mtime,
        needsRename: needsSanitization(filename)
      };
    }));
    
    res.json(videos);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// API: Refresh and rename video files
app.post('/api/videos/refresh', (req, res) => {
  try {
    const renamed = sanitizeVideoFiles();
    res.json({ 
      success: true, 
      renamed,
      message: renamed.length > 0 
        ? `Renamed ${renamed.length} file(s)` 
        : 'All files already have valid names'
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// API: Upload video (with extended timeout for large files)
app.post('/api/videos/upload', (req, res, next) => {
  // Extend timeout for large uploads (30 minutes)
  req.setTimeout(30 * 60 * 1000);
  res.setTimeout(30 * 60 * 1000);
  next();
}, upload.single('video'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded' });
  }
  res.json({ 
    filename: req.file.filename, 
    path: `/videos/${req.file.filename}`,
    size: req.file.size 
  });
});

// API: Delete video
app.delete('/api/videos/:filename', (req, res) => {
  const filename = req.params.filename;
  const videoPath = path.join(VIDEOS_DIR, filename);
  const transcriptPath = path.join(TRANSCRIPTS_DIR, filename.replace(/\.[^.]+$/, '.json'));
  const topicsPath = path.join(TOPICS_DIR, filename.replace(/\.[^.]+$/, '.json'));
  
  try {
    // Delete video file
    if (fs.existsSync(videoPath)) {
      fs.unlinkSync(videoPath);
    }
    
    // Delete transcript if exists
    if (fs.existsSync(transcriptPath)) {
      fs.unlinkSync(transcriptPath);
    }
    
    // Delete topics if exists
    if (fs.existsSync(topicsPath)) {
      fs.unlinkSync(topicsPath);
    }
    
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// API: Get transcript for video
app.get('/api/transcripts/:filename', (req, res) => {
  const transcriptPath = path.join(TRANSCRIPTS_DIR, req.params.filename.replace(/\.[^.]+$/, '.json'));
  
  if (fs.existsSync(transcriptPath)) {
    const transcript = JSON.parse(fs.readFileSync(transcriptPath, 'utf8'));
    res.json(transcript);
  } else {
    // Return empty transcript structure if none exists
    res.json({ segments: [] });
  }
});

// API: Save transcript
app.post('/api/transcripts/:filename', (req, res) => {
  const transcriptPath = path.join(TRANSCRIPTS_DIR, req.params.filename.replace(/\.[^.]+$/, '.json'));
  fs.writeFileSync(transcriptPath, JSON.stringify(req.body, null, 2));
  res.json({ success: true });
});

// API: Get topics for video
app.get('/api/topics/:filename', (req, res) => {
  const topicsPath = path.join(TOPICS_DIR, req.params.filename.replace(/\.[^.]+$/, '.json'));
  
  if (fs.existsSync(topicsPath)) {
    const topics = JSON.parse(fs.readFileSync(topicsPath, 'utf8'));
    res.json(topics);
  } else {
    res.json({ topics: [], summary: null });
  }
});

// API: Generate transcript (runs Python script)
// Store active transcription processes for progress streaming
const activeTranscriptions = new Map();

// SSE endpoint for transcription progress
app.get('/api/transcribe/:filename/progress', (req, res) => {
  const filename = req.params.filename;
  
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();
  
  // Store the response for this transcription
  const progressId = `${filename}_${Date.now()}`;
  activeTranscriptions.set(progressId, res);
  
  // Send initial connection event
  res.write(`data: ${JSON.stringify({ type: 'connected' })}\n\n`);
  
  // Clean up on disconnect
  req.on('close', () => {
    activeTranscriptions.delete(progressId);
  });
});

// Helper to broadcast progress for a transcription
function broadcastProgress(filename, data) {
  activeTranscriptions.forEach((res, key) => {
    if (key.startsWith(filename + '_')) {
      try {
        res.write(`data: ${JSON.stringify(data)}\n\n`);
      } catch (e) {
        // Client disconnected
      }
    }
  });
}

app.post('/api/transcribe/:filename', (req, res) => {
  const filename = req.params.filename;
  const videoPath = path.join(VIDEOS_DIR, filename);
  
  if (!fs.existsSync(videoPath)) {
    return res.status(404).json({ error: 'Video file not found' });
  }
  
  // Check if Python is available
  if (!pythonAvailable) {
    return res.status(503).json({ 
      error: 'Python is not installed. Please install Python 3.x to use local Whisper transcription.',
      hint: 'Run: winget install Python.Python.3.11'
    });
  }
  
  const model = req.body.model || 'large-v3';
  const device = req.body.device || 'cuda';
  const chunkMinutes = req.body.chunkMinutes ?? 0;  // 0 = auto-detect, -1 = force standard
  const autoChunkThreshold = req.body.autoChunkThreshold || 120;  // minutes
  
  const pythonScript = path.join(__dirname, 'scripts', 'transcribe.py');
  
  // Build arguments - use -u for unbuffered output
  const args = [
    '-u',  // Unbuffered output for real-time progress
    pythonScript,
    '--file', filename,
    '--model', model,
    '--device', device,
    '--ffmpeg', FFMPEG_PATH,
    '--ffprobe', FFPROBE_PATH
  ];
  
  // Add chunk settings based on mode
  if (chunkMinutes === -1) {
    // Standard mode: set very high threshold to prevent auto-chunking
    args.push('--chunk', '0');
    args.push('--auto-chunk-threshold', '99999');
  } else if (chunkMinutes > 0) {
    // Forced chunked mode
    args.push('--chunk', String(chunkMinutes));
  } else {
    // Auto mode
    args.push('--chunk', '0');
    args.push('--auto-chunk-threshold', String(autoChunkThreshold));
  }
  
  // Run transcription in background with unbuffered env
  const python = spawn(pythonCommand, args, { 
    cwd: __dirname,
    env: { ...process.env, PYTHONUNBUFFERED: '1' }
  });
  
  // Broadcast immediate start status
  broadcastProgress(filename, { type: 'status', message: 'Starting transcription...' });
  
  let output = '';
  let error = '';
  let totalSegments = 0;  // Track cumulative segments
  
  python.stdout.on('data', data => {
    const text = data.toString();
    output += text;
    console.log(text);
    
    // Parse progress from output and broadcast
    const lines = text.split('\n');
    for (const line of lines) {
      // Detect chunk progress: "--- Chunk 2/10 ---"
      const chunkMatch = line.match(/---\s*Chunk\s+(\d+)\/(\d+)\s*---/i);
      if (chunkMatch) {
        broadcastProgress(filename, {
          type: 'chunk',
          current: parseInt(chunkMatch[1]),
          total: parseInt(chunkMatch[2])
        });
      }
      
      // Detect progress percentage: "Progress: 45.2% | ETA: 12:34"
      const progressMatch = line.match(/Progress:\s*([\d.]+)%\s*\|\s*ETA:\s*([\d:]+)/i);
      if (progressMatch) {
        broadcastProgress(filename, {
          type: 'progress',
          percent: parseFloat(progressMatch[1]),
          eta: progressMatch[2]
        });
      }
      
      // Detect time range: "Time range: 0:00 - 30:00"
      const rangeMatch = line.match(/Time range:\s*([\d:]+)\s*-\s*([\d:]+)/i);
      if (rangeMatch) {
        broadcastProgress(filename, {
          type: 'range',
          start: rangeMatch[1],
          end: rangeMatch[2]
        });
      }
      
      // Detect model loading
      if (line.includes('Loading Whisper model')) {
        broadcastProgress(filename, { type: 'status', message: 'Loading AI model...' });
      }
      if (line.includes('Model loaded successfully')) {
        broadcastProgress(filename, { type: 'status', message: 'Model ready, starting transcription...' });
      }
      
      // Detect language
      const langMatch = line.match(/Detected language:\s*(\w+)/i);
      if (langMatch) {
        broadcastProgress(filename, { type: 'language', language: langMatch[1] });
      }
      
      // Detect duration
      const durationMatch = line.match(/Video duration:\s*([\d:]+)/i);
      if (durationMatch) {
        broadcastProgress(filename, { type: 'duration', duration: durationMatch[1] });
      }
      
      // Detect mode
      if (line.includes('auto-enabling chunked mode')) {
        broadcastProgress(filename, { type: 'mode', mode: 'Chunked' });
        broadcastProgress(filename, { type: 'status', message: 'Long video detected, using chunked processing...' });
      }
      if (line.includes('Using standard transcription')) {
        broadcastProgress(filename, { type: 'mode', mode: 'Standard' });
        broadcastProgress(filename, { type: 'status', message: 'Using standard transcription mode...' });
      }
      
      // Detect VAD filter status
      if (line.includes('VAD filter: enabled')) {
        broadcastProgress(filename, { type: 'status', message: 'Voice activity detection enabled...' });
      }
      
      // Detect segment count: "Chunk completed in X.Xs (Y segments)"
      const segmentMatch = line.match(/\((\d+)\s*segments?\)/i);
      if (segmentMatch) {
        totalSegments += parseInt(segmentMatch[1]);
        broadcastProgress(filename, { type: 'segments', count: totalSegments });
      }
      
      // Detect total segments at end: "Total segments: X"
      const totalSegMatch = line.match(/Total segments:\s*(\d+)/i);
      if (totalSegMatch) {
        totalSegments = parseInt(totalSegMatch[1]);
        broadcastProgress(filename, { type: 'segments', count: totalSegments });
      }
      
      // Detect extracting audio
      if (line.includes('Extracting audio')) {
        broadcastProgress(filename, { type: 'status', message: 'Extracting audio...' });
      }
      
      // Detect transcribing
      if (line.match(/^Transcribing\.\.\.$/i)) {
        broadcastProgress(filename, { type: 'status', message: 'Transcribing speech...' });
      }
    }
  });
  
  python.stderr.on('data', data => {
    error += data.toString();
    console.error(data.toString());
  });
  
  python.on('close', code => {
    // Broadcast completion
    broadcastProgress(filename, { type: 'complete', success: code === 0 });
    
    if (code === 0) {
      // Read the generated transcript
      const transcriptPath = path.join(TRANSCRIPTS_DIR, filename.replace(/\.[^.]+$/, '.json'));
      if (fs.existsSync(transcriptPath)) {
        const transcript = JSON.parse(fs.readFileSync(transcriptPath, 'utf8'));
        res.json({ success: true, transcript });
      } else {
        res.json({ success: true, message: 'Transcription complete' });
      }
    } else {
      res.status(500).json({ error: error || 'Transcription failed' });
    }
  });
});

// API: Generate topics (runs Node script)
app.post('/api/generate-topics/:filename', async (req, res) => {
  const filename = req.params.filename;
  const transcriptPath = path.join(TRANSCRIPTS_DIR, filename.replace(/\.[^.]+$/, '.json'));
  
  if (!fs.existsSync(transcriptPath)) {
    return res.status(404).json({ error: 'Transcript not found. Please transcribe the video first.' });
  }
  
  const nodeScript = path.join(__dirname, 'scripts', 'generate-topics.mjs');
  const jsonFilename = filename.replace(/\.[^.]+$/, '.json');
  
  const node = spawn('node', [nodeScript, jsonFilename], { 
    cwd: __dirname,
    env: { ...process.env }
  });
  
  let output = '';
  let error = '';
  
  node.stdout.on('data', data => {
    output += data.toString();
    console.log(data.toString());
  });
  
  node.stderr.on('data', data => {
    error += data.toString();
    console.error(data.toString());
  });
  
  node.on('close', code => {
    if (code === 0) {
      const topicsPath = path.join(TOPICS_DIR, jsonFilename);
      if (fs.existsSync(topicsPath)) {
        const topics = JSON.parse(fs.readFileSync(topicsPath, 'utf8'));
        res.json({ success: true, topics });
      } else {
        res.json({ success: true, message: 'Topics generated' });
      }
    } else {
      res.status(500).json({ error: error || 'Topic generation failed' });
    }
  });
});

// API: Get processing status for a video
app.get('/api/status/:filename', (req, res) => {
  const filename = req.params.filename;
  const baseName = filename.replace(/\.[^.]+$/, '.json');
  
  const hasTranscript = fs.existsSync(path.join(TRANSCRIPTS_DIR, baseName));
  const hasTopics = fs.existsSync(path.join(TOPICS_DIR, baseName));
  
  res.json({
    hasTranscript,
    hasTopics,
    ready: hasTranscript && hasTopics
  });
});

// API: Export single clip
app.post('/api/export-clip', async (req, res) => {
  const { videoFile, startTime, endTime, format = 'mp4', aspectRatio = 'original', cropPosition = 'center', censorTimings = [], censorMode = 'bleep' } = req.body;
  
  if (!videoFile || startTime === undefined || endTime === undefined) {
    return res.status(400).json({ error: 'Missing required parameters' });
  }
  
  const inputPath = path.join(VIDEOS_DIR, videoFile);
  if (!fs.existsSync(inputPath)) {
    return res.status(404).json({ error: 'Video file not found' });
  }
  
  const outputFilename = `clip-${Date.now()}.${format}`;
  const outputPath = path.join(EXPORTS_DIR, outputFilename);
  
  try {
    await exportClip(inputPath, outputPath, startTime, endTime, format, aspectRatio, cropPosition, censorTimings, censorMode);
    
    // Stream the file back
    res.setHeader('Content-Disposition', `attachment; filename="${outputFilename}"`);
    res.setHeader('Content-Type', format === 'mp4' ? 'video/mp4' : 'video/webm');
    
    const stream = fs.createReadStream(outputPath);
    stream.pipe(res);
    
    // Clean up after sending
    stream.on('end', () => {
      setTimeout(() => fs.unlinkSync(outputPath), 5000);
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// API: Export merged clips
app.post('/api/export-clip-merged', async (req, res) => {
  const { segments, format = 'mp4', filename = 'merged-clip', aspectRatio = 'original', cropPosition = 'center', censorTimings = [], censorMode = 'bleep' } = req.body;
  
  if (!segments || !segments.length) {
    return res.status(400).json({ error: 'No segments provided' });
  }
  
  const tempFiles = [];
  const outputFilename = `${filename}.${format}`;
  const outputPath = path.join(EXPORTS_DIR, outputFilename);
  
  try {
    // Calculate cumulative time offset for censor timings in merged output
    let cumulativeTime = 0;
    
    // Export each segment to temp file
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      const inputPath = path.join(VIDEOS_DIR, seg.videoFile);
      const tempPath = path.join(EXPORTS_DIR, `temp-${Date.now()}-${i}.${format}`);
      
      // Filter censor timings for this segment and adjust to segment-relative time
      const segmentCensorTimings = censorTimings
        .filter(t => t.start >= seg.start && t.end <= seg.end)
        .map(t => ({ ...t })); // Already relative in merged mode
      
      await exportClip(inputPath, tempPath, seg.start, seg.end, format, aspectRatio, cropPosition, segmentCensorTimings, censorMode);
      tempFiles.push(tempPath);
      
      cumulativeTime += (seg.end - seg.start);
    }
    
    // Concatenate if multiple segments
    if (tempFiles.length > 1) {
      await concatenateClips(tempFiles, outputPath, format);
    } else {
      fs.renameSync(tempFiles[0], outputPath);
      tempFiles.length = 0;
    }
    
    // Stream the file back
    res.setHeader('Content-Disposition', `attachment; filename="${outputFilename}"`);
    res.setHeader('Content-Type', format === 'mp4' ? 'video/mp4' : 'video/webm');
    
    const stream = fs.createReadStream(outputPath);
    stream.pipe(res);
    
    stream.on('end', () => {
      setTimeout(() => {
        tempFiles.forEach(f => fs.existsSync(f) && fs.unlinkSync(f));
        fs.existsSync(outputPath) && fs.unlinkSync(outputPath);
      }, 5000);
    });
  } catch (err) {
    // Cleanup on error
    tempFiles.forEach(f => fs.existsSync(f) && fs.unlinkSync(f));
    res.status(500).json({ error: err.message });
  }
});

// Build FFmpeg filter for aspect ratio conversion
function buildAspectRatioFilter(aspectRatio, cropPosition) {
  if (aspectRatio === 'original') return null;
  
  // Parse target aspect ratio
  const [targetW, targetH] = aspectRatio.split(':').map(Number);
  const targetRatio = targetW / targetH;
  
  // Standard output sizes for each aspect ratio
  const outputSizes = {
    '16:9': { w: 1920, h: 1080 },
    '9:16': { w: 1080, h: 1920 },
    '1:1': { w: 1080, h: 1080 },
    '4:5': { w: 1080, h: 1350 }
  };
  
  const size = outputSizes[aspectRatio] || { w: 1080, h: 1080 };
  
  // For 9:16, cropPosition can be a number (0-100) for precise horizontal position
  // For other ratios, it's 'left', 'center', or 'right'
  let cropX;
  
  if (aspectRatio === '9:16' && typeof cropPosition === 'number') {
    // Numeric position: 0 = left edge, 50 = center, 100 = right edge
    // Calculate the crop X position based on percentage
    // We need to crop from a 16:9 source to 9:16
    // cropX = (source_width - crop_width) * (percentage / 100)
    cropX = `(iw-${size.w})*(${cropPosition}/100)`;
  } else {
    // Named positions for non-9:16 ratios
    const positionMap = {
      'left': '0',
      'center': `(iw-${size.w})/2`,
      'right': `iw-${size.w}`
    };
    cropX = positionMap[cropPosition] || positionMap['center'];
  }
  
  // Build filter:
  // 1. Scale to ensure we have enough height (keeping aspect ratio)
  // 2. Crop to target size
  // 3. Scale to final output size (in case of rounding issues)
  const filter = `scale=-1:${size.h}:flags=lanczos,crop=${size.w}:${size.h}:${cropX}:0,scale=${size.w}:${size.h}`;
  
  return filter;
}

// Build audio filter for censorship (muting or bleep)
function buildCensorAudioFilter(censorTimings, clipStartTime = 0, censorMode = 'bleep') {
  if (!censorTimings || censorTimings.length === 0) return null;
  
  // Build volume filter expressions to mute during censored words
  // Each timing is adjusted relative to the clip start time
  const volumeExpressions = censorTimings.map(t => {
    const start = t.start - clipStartTime;
    const end = t.end - clipStartTime;
    // Mute audio: between(t,start,end) returns 1 when in range, we want volume=0 then
    return `between(t,${start.toFixed(3)},${end.toFixed(3)})`;
  });
  
  // Combine: if any censor range is active, volume = 0, otherwise volume = 1
  const condition = volumeExpressions.join('+');
  const muteFilter = `volume='if(gt(${condition},0),0,1)':eval=frame`;
  
  if (censorMode === 'mute') {
    return muteFilter;
  }
  
  // Bleep mode: generate a 1kHz sine wave, mix it in when censoring
  // Create sine wave that plays only during censored segments
  const bleepCondition = volumeExpressions.join('+');
  // Combine: [0] original muted + [1] sine wave bleep
  // Using amix to combine the muted audio with sine wave bleep
  const bleepFilter = `[0:a]${muteFilter}[muted];sine=f=1000:r=44100,${muteFilter.replace(/0,1/g, '1,0')}[bleep];[muted][bleep]amix=inputs=2:duration=shortest`;
  
  return bleepFilter;
}

// Export a single clip using FFmpeg
function exportClip(inputPath, outputPath, startTime, endTime, format, aspectRatio = 'original', cropPosition = 'center', censorTimings = [], censorMode = 'bleep') {
  return new Promise((resolve, reject) => {
    const duration = endTime - startTime;
    const aspectFilter = buildAspectRatioFilter(aspectRatio, cropPosition);
    const censorFilter = buildCensorAudioFilter(censorTimings, startTime, censorMode);
    
    const args = [
      '-y',
      '-ss', startTime.toString(),
      '-i', inputPath,
      '-t', duration.toString()
    ];
    
    // Add video filter for aspect ratio
    if (aspectFilter) {
      args.push('-vf', aspectFilter);
    }
    
    // Add audio filter for censorship
    if (censorFilter) {
      // Complex filter for bleep mode
      if (censorMode === 'bleep' && censorTimings.length > 0) {
        args.push('-filter_complex', censorFilter);
      } else {
        args.push('-af', censorFilter);
      }
    }
    
    args.push(
      '-c:v', format === 'webm' ? 'libvpx-vp9' : 'libx264',
      '-c:a', format === 'webm' ? 'libopus' : 'aac',
      '-preset', 'fast',
      outputPath
    );
    
    const ffmpeg = spawn(FFMPEG_PATH, args);
    let error = '';
    
    ffmpeg.stderr.on('data', data => error += data);
    
    ffmpeg.on('close', code => {
      if (code === 0) resolve();
      else reject(new Error(error || 'FFmpeg failed'));
    });
  });
}

// Concatenate multiple clips
function concatenateClips(inputFiles, outputPath, format) {
  return new Promise((resolve, reject) => {
    // Create concat file list
    const listPath = path.join(EXPORTS_DIR, `concat-${Date.now()}.txt`);
    const listContent = inputFiles.map(f => `file '${f.replace(/\\/g, '/')}'`).join('\n');
    fs.writeFileSync(listPath, listContent);
    
    const args = [
      '-y',
      '-f', 'concat',
      '-safe', '0',
      '-i', listPath,
      '-c', 'copy',
      outputPath
    ];
    
    const ffmpeg = spawn(FFMPEG_PATH, args);
    let error = '';
    
    ffmpeg.stderr.on('data', data => error += data);
    
    ffmpeg.on('close', code => {
      fs.unlinkSync(listPath);
      if (code === 0) resolve();
      else reject(new Error(error || 'FFmpeg concat failed'));
    });
  });
}

// API: Get config (for frontend)
app.get('/api/config', (req, res) => {
  res.json({
    ffmpegAvailable: fs.existsSync(FFMPEG_PATH),
    videosDir: VIDEOS_DIR
  });
});

const server = app.listen(PORT, () => {
  console.log(`
╔═══════════════════════════════════════════════════╗
║           VIDEO CLIPPER                           ║
║   http://localhost:${PORT}                          ║
║   Max upload: 50GB | Timeout: 30min               ║
╚═══════════════════════════════════════════════════╝
  `);
});

// Set server timeout for large file uploads (30 minutes)
server.timeout = 30 * 60 * 1000;
server.keepAliveTimeout = 30 * 60 * 1000;
server.headersTimeout = 31 * 60 * 1000;
