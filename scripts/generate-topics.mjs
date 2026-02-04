import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// API configuration - prioritize DeepSeek, fallback to OpenAI
const USE_DEEPSEEK = !!process.env.DEEPSEEK_API_KEY;
const API_KEY = process.env.DEEPSEEK_API_KEY || process.env.OPENAI_API_KEY || '';
const API_URL = USE_DEEPSEEK
  ? 'https://api.deepseek.com/v1/chat/completions'
  : 'https://api.openai.com/v1/chat/completions';
const MODEL = USE_DEEPSEEK ? 'deepseek-chat' : 'gpt-4o-mini';

if (!API_KEY) {
  console.error('Please set DEEPSEEK_API_KEY or OPENAI_API_KEY environment variable');
  process.exit(1);
}

const transcriptsDir = path.join(__dirname, '../transcripts');
const topicsDir = path.join(__dirname, '../topics');

// Create directories if they don't exist
if (!fs.existsSync(topicsDir)) {
  fs.mkdirSync(topicsDir, { recursive: true });
}

// Read all transcript files
const transcriptFiles = fs.readdirSync(transcriptsDir).filter(f => f.endsWith('.json'));

console.log(`Found ${transcriptFiles.length} transcript files`);
console.log(`Using API: ${API_URL}`);
console.log(`Model: ${MODEL}`);

async function generateTopics(transcriptPath, outputPath) {
  try {
    const transcript = JSON.parse(fs.readFileSync(transcriptPath, 'utf8'));

    // Extract text with timestamps for better key moment detection
    let textWithTimestamps = '';
    let firstTimestamp = 0;
    let lastTimestamp = 0;
    let segments = [];
    
    if (transcript.segments && transcript.segments.length > 0) {
      segments = transcript.segments;
      firstTimestamp = segments[0].start;
      lastTimestamp = segments[segments.length - 1].end;
      textWithTimestamps = segments.map(s => {
        const mins = Math.floor(s.start / 60);
        const secs = Math.floor(s.start % 60);
        const ts = `${mins}:${secs.toString().padStart(2, '0')}`;
        return `[${ts}] ${s.text}`;
      }).join('\n');
    } else {
      textWithTimestamps = transcript.full_text || '';
    }

    // For long videos (>1 hour), sample from throughout the video
    const videoDurationMins = (lastTimestamp - firstTimestamp) / 60;
    let sampledText = textWithTimestamps;
    let samplingNote = '';
    
    if (videoDurationMins > 60 && segments.length > 0) {
      // Sample ~500 words from each 30-minute section
      const sectionDuration = 30 * 60; // 30 minutes in seconds
      const numSections = Math.ceil((lastTimestamp - firstTimestamp) / sectionDuration);
      const wordsPerSection = Math.floor(6000 / numSections); // Total ~6000 words budget
      
      let sampledSegments = [];
      for (let i = 0; i < numSections; i++) {
        const sectionStart = firstTimestamp + (i * sectionDuration);
        const sectionEnd = sectionStart + sectionDuration;
        
        // Get segments in this section
        const sectionSegs = segments.filter(s => s.start >= sectionStart && s.start < sectionEnd);
        
        if (sectionSegs.length > 0) {
          // Take segments from this section up to word limit
          let sectionWords = 0;
          let sectionText = [];
          for (const s of sectionSegs) {
            const segWords = (s.text || '').split(' ').length;
            if (sectionWords + segWords <= wordsPerSection) {
              const mins = Math.floor(s.start / 60);
              const secs = Math.floor(s.start % 60);
              const ts = `${mins}:${secs.toString().padStart(2, '0')}`;
              sectionText.push(`[${ts}] ${s.text}`);
              sectionWords += segWords;
            }
          }
          if (sectionText.length > 0) {
            const sectionLabel = `--- SECTION ${i + 1} (${Math.floor(sectionStart / 60)}-${Math.floor(sectionEnd / 60)} min) ---`;
            sampledSegments.push(sectionLabel + '\n' + sectionText.join('\n'));
          }
        }
      }
      
      sampledText = sampledSegments.join('\n\n');
      samplingNote = `NOTE: This is a ${Math.round(videoDurationMins / 60 * 10) / 10}-hour video. The transcript below is SAMPLED from ${numSections} sections across the full duration. Each section header shows the time range. Find clips from ALL sections, not just early ones.`;
    }

    const words = sampledText.split(' ');
    const truncatedText = words.slice(0, 10000).join(' ');
    const duration = transcript.duration ? Math.round(transcript.duration / 3600 * 10) / 10 + ' hours' : 'unknown length';
    const lastTs = `${Math.floor(lastTimestamp / 60)}:${Math.floor(lastTimestamp % 60).toString().padStart(2, '0')}`;
    const startNote = firstTimestamp > 60 
      ? `NOTE: The transcript starts at ${Math.floor(firstTimestamp / 60)}:${Math.floor(firstTimestamp % 60).toString().padStart(2, '0')} (first ${Math.floor(firstTimestamp / 60)} minutes may be intro/music with no speech).`
      : '';

    const response = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${API_KEY}`
      },
      body: JSON.stringify({
        model: MODEL,
        messages: [
          {
            role: 'system',
            content: `You are analyzing video transcripts with timestamps. The video is ${duration} long (ends around ${lastTs}).
${startNote}
${samplingNote}
Extract key information and return JSON:
{
  "summary": "2-3 sentence summary of the main content and purpose",
  "topics": ["Topic 1", "Topic 2", ...], // 5-15 specific topics/subjects discussed (be specific, not generic)
  "keyMoments": [
    {"time": "M:SS", "description": "what happens/is discussed at this moment"}
  ], // 15-25 key moments DISTRIBUTED THROUGHOUT the video - use ACTUAL timestamps from the transcript [M:SS] markers. Include moments from EVERY section.
  "suggestedClips": [
    {
      "start": "M:SS",
      "end": "M:SS", 
      "title": "catchy YouTube title for this segment",
      "type": "interview|reaction|rant|story|debate|explainer|drama|funny",
      "description": "brief description of why this would make a good standalone video"
    }
  ], // 10-20 longer segments (10-45+ min) that would work as standalone YouTube videos. MUST COVER THE ENTIRE VIDEO - include clips from EVERY section. For 8-hour streams, aim for 15-20 clips minimum.
  "category": "category like News Commentary, Tutorial, Interview, Gaming, Vlog, Documentary, etc."
}
CRITICAL REQUIREMENTS: 
- For keyMoments and suggestedClips, use ONLY timestamps that appear in [brackets] in the transcript
- suggestedClips should be LONGER cohesive segments (10-45 minutes) with clear start/end points
- DISTRIBUTE clips across the ENTIRE video - if there are multiple sections labeled, include clips from EACH section
- For long videos (4+ hours), include at least 2-3 clips per hour of content
- Look for natural topic transitions to find good clip boundaries
Only return valid JSON, no markdown.`
          },
          {
            role: 'user',
            content: `Analyze this timestamped transcript and extract topics, summary, key moments, and suggested clips. The video is ${duration} ending around ${lastTs}. Cover ALL sections:\n\n${truncatedText}`
          }
        ],
        temperature: 0.3,
        max_tokens: 4000
      })
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error(`API error for ${path.basename(transcriptPath)}: ${response.status} - ${errorText}`);
      return false;
    }

    const result = await response.json();
    const content = result.choices[0].message.content;
    
    let parsed;
    try {
      // Handle markdown-wrapped JSON
      let jsonContent = content;
      if (content.includes('```json')) {
        jsonContent = content.replace(/```json\s*/g, '').replace(/```\s*/g, '').trim();
      } else if (content.includes('```')) {
        jsonContent = content.replace(/```\s*/g, '').trim();
      }
      parsed = JSON.parse(jsonContent);
    } catch (e) {
      console.error(`Failed to parse JSON for ${path.basename(transcriptPath)}:`, content);
      return false;
    }

    // Add metadata
    parsed.filename = transcript.filename;
    parsed.duration = transcript.duration;
    parsed.generatedAt = new Date().toISOString();

    fs.writeFileSync(outputPath, JSON.stringify(parsed, null, 2));
    console.log(`✓ Generated topics for ${path.basename(transcriptPath)}`);
    return true;

  } catch (error) {
    console.error(`Error processing ${path.basename(transcriptPath)}:`, error);
    return false;
  }
}

async function processAll() {
  // Filter to only missing topics
  const missingTopics = transcriptFiles.filter(file => {
    const outputPath = path.join(topicsDir, file);
    return !fs.existsSync(outputPath);
  });

  console.log(`Found ${missingTopics.length} missing topic files to generate`);

  let success = 0;
  let failed = 0;

  for (let i = 0; i < missingTopics.length; i++) {
    const file = missingTopics[i];
    const transcriptPath = path.join(transcriptsDir, file);
    const outputPath = path.join(topicsDir, file);

    console.log(`Processing ${i + 1}/${missingTopics.length}: ${file}`);

    const result = await generateTopics(transcriptPath, outputPath);
    if (result) success++;
    else failed++;

    // Rate limit
    if (i < missingTopics.length - 1) {
      console.log('Waiting 1 second...');
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
  }

  console.log(`\nDone! Success: ${success}, Failed: ${failed}`);
}

// Allow single file processing
const singleFile = process.argv[2];
if (singleFile) {
  const transcriptPath = path.join(transcriptsDir, singleFile);
  const outputPath = path.join(topicsDir, singleFile);
  
  if (!fs.existsSync(transcriptPath)) {
    console.error(`File not found: ${transcriptPath}`);
    process.exit(1);
  }
  
  generateTopics(transcriptPath, outputPath).then(success => {
    process.exit(success ? 0 : 1);
  });
} else {
  processAll().catch(console.error);
}
