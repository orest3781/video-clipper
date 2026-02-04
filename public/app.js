// Video Clipper - Main Application

// State
const state = {
  videos: [],
  selectedVideo: null,
  transcript: { segments: [] },
  topics: null,
  queue: [],
  nextQueueId: 1,
  selectedQueueItems: new Set(),
  exportMode: 'single',
  exportFormat: 'mp4',
  exportAspect: 'original',
  exportCropPosition: 'center',
  cropSliderValue: 50,
  lastClickedSegmentIndex: null,
  playbackSpeed: 1,
  playbackSpeeds: [0.5, 0.75, 1, 1.25, 1.5, 2],
  // I/O Point marking
  inPoint: null,
  outPoint: null,
  // Search state
  searchQuery: '',
  searchMatches: [],
  currentSearchIndex: -1,
  // Censorship feature (upgraded)
  censorWords: [], // Array of {word, enabled, category}
  censorEnabled: false,
  censorMode: 'bleep', // 'mute' or 'bleep'
  censorMatchMode: 'contains', // 'exact', 'contains', 'regex'
  // Karaoke mode
  karaokeEnabled: true,
  // Sidebar state
  videoSortBy: 'name',
  videoSortAsc: true
};

// Local Storage keys
const STORAGE_KEY = 'videoClipper_project';
const CENSOR_WORDS_KEY = 'videoClipper_censorWords';

// DOM Elements
let videoElement = null;

// Initialize
document.addEventListener('DOMContentLoaded', init);

async function init() {
  setupEventListeners();
  setupKeyboardShortcuts();
  setupDragAndDrop();
  setupTranscriptSearch();
  setupCensorshipFeature();
  setupSidebarFeatures();
  loadProjectState(); // Load saved state
  loadCensorWords(); // Load saved censor words
  await loadVideos();
}

// Event Listeners
function setupEventListeners() {
  // Upload
  document.getElementById('uploadBtn').addEventListener('click', () => {
    document.getElementById('uploadInput').click();
  });
  document.getElementById('uploadInput').addEventListener('change', handleUpload);
  
  // Refresh button
  document.getElementById('refreshBtn')?.addEventListener('click', refreshAndRenameVideos);
  
  // Search
  document.getElementById('videoSearch').addEventListener('input', (e) => {
    renderVideoList(e.target.value);
  });
  
  // Video controls
  document.getElementById('playPauseBtn').addEventListener('click', togglePlayPause);
  document.getElementById('muteBtn').addEventListener('click', toggleMute);
  document.getElementById('volumeSlider').addEventListener('input', handleVolumeChange);
  document.getElementById('timeline').addEventListener('click', handleTimelineClick);
  document.getElementById('timeline').addEventListener('mousemove', handleTimelineHover);
  document.getElementById('timeline').addEventListener('mouseleave', hideTimelineTooltip);
  
  // Skip buttons
  document.getElementById('skipBackBtn')?.addEventListener('click', () => skipTime(-10));
  document.getElementById('skipForwardBtn')?.addEventListener('click', () => skipTime(10));
  
  // Playback speed
  document.getElementById('playbackSpeedBtn')?.addEventListener('click', cyclePlaybackSpeed);
  
  // AI Processing
  document.getElementById('transcribeBtn').addEventListener('click', startTranscription);
  document.getElementById('generateTopicsBtn').addEventListener('click', generateTopics);
  
  // Tab switching
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
  
  // Summary popover toggle
  document.getElementById('summaryInfoBtn')?.addEventListener('click', toggleSummaryPopover);
  
  // Close popover when clicking outside
  document.addEventListener('click', (e) => {
    const popover = document.getElementById('summaryPopover');
    const btn = document.getElementById('summaryInfoBtn');
    if (popover && popover.style.display !== 'none' && !popover.contains(e.target) && !btn?.contains(e.target)) {
      popover.style.display = 'none';
    }
  });
  
  // Segments
  document.getElementById('addSegmentBtn').addEventListener('click', openAddSegmentModal);
  document.getElementById('addAllBtn').addEventListener('click', addAllToQueue);
  
  // Segment modal
  document.getElementById('closeSegmentModal').addEventListener('click', closeSegmentModal);
  document.getElementById('cancelSegment').addEventListener('click', closeSegmentModal);
  document.getElementById('saveSegment').addEventListener('click', saveSegment);
  
  // Keyboard shortcuts modal
  document.getElementById('keyboardShortcutsBtn')?.addEventListener('click', openShortcutsModal);
  document.getElementById('closeShortcutsModal')?.addEventListener('click', closeShortcutsModal);
  
  // Clear queue
  document.getElementById('clearQueueBtn')?.addEventListener('click', clearQueue);
  
  // Select all queue items
  document.getElementById('selectAllQueueBtn')?.addEventListener('click', selectAllQueueItems);
  
  // Export presets
  document.querySelectorAll('.export-preset').forEach(btn => {
    btn.addEventListener('click', () => applyExportPreset(btn.dataset.preset));
  });

  // Export options
  document.querySelectorAll('[data-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-mode]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.exportMode = btn.dataset.mode;
      document.getElementById('filenameGroup').style.display = 
        state.exportMode === 'single' ? 'block' : 'none';
    });
  });
  
  document.querySelectorAll('[data-format]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-format]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.exportFormat = btn.dataset.format;
    });
  });
  
  // Aspect ratio toggles
  document.querySelectorAll('[data-aspect]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-aspect]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.exportAspect = btn.dataset.aspect;
      
      // Show/hide crop position selector (for non-9:16)
      const cropGroup = document.getElementById('cropPositionGroup');
      const sliderGroup = document.getElementById('cropSliderGroup');
      
      if (state.exportAspect === '9:16') {
        // Show slider for 9:16
        cropGroup.style.display = 'none';
        sliderGroup.style.display = 'block';
        updateCropSliderPreview();
      } else if (state.exportAspect !== 'original') {
        // Show buttons for other ratios
        cropGroup.style.display = 'block';
        sliderGroup.style.display = 'none';
      } else {
        // Hide both for original
        cropGroup.style.display = 'none';
        sliderGroup.style.display = 'none';
      }
    });
  });
  
  // Crop position toggles
  document.querySelectorAll('[data-crop]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-crop]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.exportCropPosition = btn.dataset.crop;
    });
  });
  
  // Crop slider for 9:16
  const cropSlider = document.getElementById('cropSlider');
  if (cropSlider) {
    cropSlider.addEventListener('input', (e) => {
      state.cropSliderValue = parseInt(e.target.value);
      document.getElementById('cropSliderValue').textContent = `${state.cropSliderValue}%`;
      updateCropSliderPreview();
      // Sync with preview slider
      const previewSlider = document.getElementById('previewCropRange');
      if (previewSlider) {
        previewSlider.value = state.cropSliderValue;
        document.getElementById('previewCropValue').textContent = `${state.cropSliderValue}%`;
      }
    });
  }
  
  // Preview crop slider for 9:16
  const previewCropSlider = document.getElementById('previewCropRange');
  if (previewCropSlider) {
    previewCropSlider.addEventListener('input', (e) => {
      state.cropSliderValue = parseInt(e.target.value);
      document.getElementById('previewCropValue').textContent = `${state.cropSliderValue}%`;
      // Sync with export slider
      const exportSlider = document.getElementById('cropSlider');
      if (exportSlider) {
        exportSlider.value = state.cropSliderValue;
        document.getElementById('cropSliderValue').textContent = `${state.cropSliderValue}%`;
      }
      updateCropSliderPreview();
      // Update preview video position live
      updatePreviewCropPosition();
    });
  }
  
  // Preview & Export
  document.getElementById('previewBtn').addEventListener('click', openPreview);
  document.getElementById('exportBtn').addEventListener('click', startExport);
  document.getElementById('closePreviewModal').addEventListener('click', closePreview);
  
  // Preview controls
  document.getElementById('previewPrev').addEventListener('click', previewPrev);
  document.getElementById('previewPlayPause').addEventListener('click', previewTogglePlay);
  document.getElementById('previewNext').addEventListener('click', previewNext);
  
  // I/O Point controls
  document.getElementById('clearInPoint')?.addEventListener('click', () => clearIOPoint('in'));
  document.getElementById('clearOutPoint')?.addEventListener('click', () => clearIOPoint('out'));
  document.getElementById('addIoSegmentBtn')?.addEventListener('click', addIOPointsToQueue);
  
  // Close modals on escape
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeAllModals();
    }
  });
  
  // Close modals on backdrop click
  document.querySelectorAll('.modal').forEach(modal => {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        modal.classList.remove('active');
      }
    });
  });
}

// Keyboard Shortcuts
function setupKeyboardShortcuts() {
  document.addEventListener('keydown', (e) => {
    // Don't trigger shortcuts when typing in inputs
    if (e.target.matches('input, textarea')) return;
    
    switch (e.key.toLowerCase()) {
      case ' ':
        e.preventDefault();
        togglePlayPause();
        break;
      case 'j':
        e.preventDefault();
        skipTime(-10);
        break;
      case 'l':
        e.preventDefault();
        skipTime(10);
        break;
      case 'arrowleft':
        e.preventDefault();
        skipTime(-5);
        break;
      case 'arrowright':
        e.preventDefault();
        skipTime(5);
        break;
      case 'arrowup':
        e.preventDefault();
        adjustVolume(0.1);
        break;
      case 'arrowdown':
        e.preventDefault();
        adjustVolume(-0.1);
        break;
      case 'm':
        e.preventDefault();
        toggleMute();
        break;
      case 'n':
        if (!e.ctrlKey && !e.metaKey) {
          e.preventDefault();
          openAddSegmentModal();
        }
        break;
      case 'i':
        e.preventDefault();
        setInPoint();
        break;
      case 'o':
        e.preventDefault();
        setOutPoint();
        break;
      case 'x':
        e.preventDefault();
        clearIOPoints();
        break;
      case 'enter':
        // Add I/O clip to queue
        if (state.inPoint !== null && state.outPoint !== null) {
          e.preventDefault();
          addIOPointsToQueue();
        }
        break;
      case 'f':
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          document.getElementById('transcriptSearch')?.focus();
        }
        break;
      case 'u':
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          document.getElementById('uploadInput').click();
        }
        break;
      case '?':
        openShortcutsModal();
        break;
    }
  });
}

function skipTime(seconds) {
  if (!videoElement) return;
  videoElement.currentTime = Math.max(0, Math.min(videoElement.duration, videoElement.currentTime + seconds));
}

function adjustVolume(delta) {
  if (!videoElement) return;
  const newVolume = Math.max(0, Math.min(1, videoElement.volume + delta));
  videoElement.volume = newVolume;
  document.getElementById('volumeSlider').value = newVolume;
  showToast(`Volume: ${Math.round(newVolume * 100)}%`, 'info');
}

function cyclePlaybackSpeed() {
  if (!videoElement) return;
  const currentIndex = state.playbackSpeeds.indexOf(state.playbackSpeed);
  const nextIndex = (currentIndex + 1) % state.playbackSpeeds.length;
  state.playbackSpeed = state.playbackSpeeds[nextIndex];
  videoElement.playbackRate = state.playbackSpeed;
  
  const label = document.querySelector('.speed-label');
  if (label) {
    label.textContent = state.playbackSpeed + 'x';
  }
  showToast(`Speed: ${state.playbackSpeed}x`, 'info');
}

function openShortcutsModal() {
  document.getElementById('shortcutsModal')?.classList.add('active');
}

function closeShortcutsModal() {
  document.getElementById('shortcutsModal')?.classList.remove('active');
}

function closeAllModals() {
  document.querySelectorAll('.modal.active').forEach(modal => {
    modal.classList.remove('active');
  });
}

function clearQueue() {
  if (state.queue.length === 0) return;
  if (confirm('Clear all items from queue?')) {
    state.queue = [];
    state.selectedQueueItems.clear();
    renderSegments();
    renderQueue();
    saveProjectState();
    showToast('Queue cleared', 'info');
  }
}

// Toggle export options visibility
function toggleExportOptions() {
  const advanced = document.getElementById('exportAdvanced');
  if (!advanced) return;
  
  const isVisible = advanced.style.display !== 'none';
  advanced.style.display = isVisible ? 'none' : 'block';
}

// Export presets
const EXPORT_PRESETS = {
  youtube: { aspect: '16:9', format: 'mp4', mode: 'single' },
  tiktok: { aspect: '9:16', format: 'mp4', mode: 'single' },
  instagram: { aspect: '1:1', format: 'mp4', mode: 'single' },
  custom: null // Custom shows advanced options
};

function applyExportPreset(presetName) {
  const advancedEl = document.getElementById('exportAdvanced');
  
  // Update preset button states
  document.querySelectorAll('.export-preset').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.preset === presetName);
  });
  
  if (presetName === 'custom') {
    // Show advanced options for custom
    if (advancedEl) advancedEl.style.display = 'block';
    return;
  }
  
  const preset = EXPORT_PRESETS[presetName];
  if (!preset) return;
  
  // Hide advanced options for presets
  if (advancedEl) advancedEl.style.display = 'none';
  
  // Update state
  state.exportAspect = preset.aspect;
  state.exportFormat = preset.format;
  state.exportMode = preset.mode;
  
  // Update UI - Mode buttons
  document.querySelectorAll('[data-mode]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.mode === preset.mode);
  });
  
  // Update UI - Format buttons
  document.querySelectorAll('[data-format]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.format === preset.format);
  });
  
  // Update UI - Aspect buttons
  document.querySelectorAll('[data-aspect]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.aspect === preset.aspect);
  });
  
  // Handle crop position visibility
  const cropGroup = document.getElementById('cropPositionGroup');
  const sliderGroup = document.getElementById('cropSliderGroup');
  
  if (preset.aspect === '9:16') {
    if (cropGroup) cropGroup.style.display = 'flex';
    if (sliderGroup) sliderGroup.style.display = 'flex';
    updateCropSliderPreview();
  } else if (preset.aspect !== 'original') {
    if (cropGroup) cropGroup.style.display = 'flex';
    if (sliderGroup) sliderGroup.style.display = 'none';
  } else {
    if (cropGroup) cropGroup.style.display = 'none';
    if (sliderGroup) sliderGroup.style.display = 'none';
  }
  
  showToast(`${presetName.charAt(0).toUpperCase() + presetName.slice(1)} preset applied`, 'success');
}

// Drag and Drop for file upload
function setupDragAndDrop() {
  const dropZone = document.getElementById('dropZone');
  const videoListPanel = document.querySelector('.video-list-panel');
  
  if (!dropZone || !videoListPanel) return;
  
  ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
    videoListPanel.addEventListener(eventName, preventDefaults, false);
    document.body.addEventListener(eventName, preventDefaults, false);
  });
  
  function preventDefaults(e) {
    e.preventDefault();
    e.stopPropagation();
  }
  
  ['dragenter', 'dragover'].forEach(eventName => {
    videoListPanel.addEventListener(eventName, () => {
      dropZone.classList.add('active');
    }, false);
  });
  
  ['dragleave', 'drop'].forEach(eventName => {
    videoListPanel.addEventListener(eventName, () => {
      dropZone.classList.remove('active');
    }, false);
  });
  
  dropZone.addEventListener('drop', handleDrop, false);
}

async function handleDrop(e) {
  const files = e.dataTransfer.files;
  if (files.length === 0) return;
  
  const file = files[0];
  if (!file.type.startsWith('video/')) {
    showToast('Please drop a video file', 'error');
    return;
  }
  
  await uploadVideoFile(file);
}

// Timeline tooltip
function handleTimelineHover(e) {
  if (!videoElement) return;
  
  const timeline = e.currentTarget;
  const rect = timeline.getBoundingClientRect();
  const percent = (e.clientX - rect.left) / rect.width;
  const time = percent * videoElement.duration;
  
  const tooltip = document.getElementById('timelineTooltip');
  const thumb = document.getElementById('timelineThumb');
  
  if (tooltip) {
    tooltip.textContent = formatDuration(time);
    tooltip.style.left = `${percent * 100}%`;
  }
  
  if (thumb) {
    thumb.style.left = `${percent * 100}%`;
  }
}

function hideTimelineTooltip() {
  // Tooltip hides via CSS :hover
}

// AI Transcription
async function startTranscription() {
  if (!state.selectedVideo) {
    showToast('Select a video first', 'error');
    return;
  }
  
  const btn = document.getElementById('transcribeBtn');
  const btnText = btn?.querySelector('.btn-text');
  const originalText = btnText?.textContent || 'Transcribe';
  
  // Update button state
  btn?.classList.add('transcribing');
  if (btnText) btnText.textContent = 'Transcribing...';
  
  // Auto mode: let server decide based on video length
  const requestBody = { 
    model: 'large-v3', 
    device: 'cuda',
    chunkMinutes: 0,  // 0 = auto
    autoChunkThreshold: 120  // 2 hours
  };
  
  showProcessingModal('Transcribing Video', 'Connecting...', true);
  
  // Connect to SSE for progress updates FIRST
  let eventSource = null;
  try {
    eventSource = new EventSource(`/api/transcribe/${encodeURIComponent(state.selectedVideo)}/progress`);
    
    eventSource.onmessage = (event) => {
      console.log('SSE:', event.data);  // Debug
      const data = JSON.parse(event.data);
      updateTranscriptionProgress(data);
    };
    
    eventSource.onerror = (e) => {
      console.error('SSE error:', e);
    };
    
    eventSource.onopen = () => {
      console.log('SSE connected');
      document.getElementById('processingText').textContent = 'Starting transcription...';
    };
  } catch (e) {
    console.error('SSE not supported:', e);
  }
  
  try {
    const response = await fetch(`/api/transcribe/${encodeURIComponent(state.selectedVideo)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody)
    });
    
    // Close SSE connection
    if (eventSource) eventSource.close();
    
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || 'Transcription failed');
    }
    
    const result = await response.json();
    hideProcessingModal();
    
    // Reset button state
    btn?.classList.remove('transcribing');
    if (btnText) btnText.textContent = originalText;
    
    if (result.transcript) {
      state.transcript = result.transcript;
      renderSegments();
      renderTimelineSegments();
    }
    
    showToast('Transcription complete!', 'success');
    await loadVideos(); // Refresh status badges
    
  } catch (err) {
    if (eventSource) eventSource.close();
    hideProcessingModal();
    
    // Reset button state
    btn?.classList.remove('transcribing');
    if (btnText) btnText.textContent = originalText;
    
    showToast(`Transcription failed: ${err.message}`, 'error');
  }
}

// Update transcription progress UI
let transcriptionSegmentCount = 0;

function updateTranscriptionProgress(data) {
  const progressPanel = document.getElementById('transcriptionProgress');
  if (!progressPanel) return;
  
  progressPanel.style.display = 'block';
  
  switch (data.type) {
    case 'connected':
      document.getElementById('progressStatus').textContent = 'Connected, waiting for transcription...';
      break;
      
    case 'status':
      document.getElementById('progressStatus').textContent = data.message;
      document.getElementById('processingText').textContent = data.message;
      break;
      
    case 'mode':
      document.getElementById('progressMode').style.display = 'flex';
      document.getElementById('modeValue').textContent = data.mode;
      break;
      
    case 'duration':
      document.getElementById('progressDuration').style.display = 'flex';
      document.getElementById('durationValue').textContent = data.duration;
      break;
      
    case 'language':
      document.getElementById('progressLanguage').style.display = 'flex';
      document.getElementById('languageValue').textContent = data.language.toUpperCase();
      break;
      
    case 'chunk':
      document.getElementById('progressChunk').style.display = 'flex';
      document.getElementById('chunkValue').textContent = `${data.current}/${data.total}`;
      document.getElementById('processingText').textContent = `Processing chunk ${data.current} of ${data.total}...`;
      break;
      
    case 'range':
      document.getElementById('progressRange').style.display = 'flex';
      document.getElementById('rangeValue').textContent = `${data.start} → ${data.end}`;
      break;
      
    case 'segments':
      document.getElementById('progressSegments').style.display = 'flex';
      document.getElementById('segmentsValue').textContent = data.count.toLocaleString();
      transcriptionSegmentCount = data.count;
      break;
      
    case 'progress':
      document.getElementById('progressBarContainer').style.display = 'flex';
      document.getElementById('progressBarFill').style.width = `${data.percent}%`;
      document.getElementById('progressPercent').textContent = `${Math.round(data.percent)}%`;
      
      document.getElementById('progressETA').style.display = 'flex';
      document.getElementById('etaValue').textContent = data.eta;
      break;
      
    case 'complete':
      if (data.success) {
        document.getElementById('progressStatus').textContent = `✓ Complete! ${transcriptionSegmentCount.toLocaleString()} segments transcribed`;
        document.getElementById('progressBarFill').style.width = '100%';
        document.getElementById('progressPercent').textContent = '100%';
      }
      break;
  }
}

// AI Topic Generation
async function generateTopics() {
  if (!state.selectedVideo) {
    showToast('Select a video first', 'error');
    return;
  }
  
  // Check if transcript exists
  if (!state.transcript.segments || state.transcript.segments.length === 0) {
    showToast('Please transcribe the video first', 'error');
    return;
  }
  
  showProcessingModal('Generating Topics', 'Analyzing transcript with AI...');
  
  try {
    const response = await fetch(`/api/generate-topics/${encodeURIComponent(state.selectedVideo)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    });
    
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || 'Topic generation failed');
    }
    
    const result = await response.json();
    hideProcessingModal();
    
    if (result.topics) {
      state.topics = result.topics;
      renderVideoInfo();
    }
    
    showToast('Topics generated!', 'success');
    await loadVideos(); // Refresh status badges
    
  } catch (err) {
    hideProcessingModal();
    showToast(`Topic generation failed: ${err.message}`, 'error');
  }
}

function showProcessingModal(title, text, showTranscriptionProgress = false) {
  document.getElementById('processingTitle').textContent = title;
  document.getElementById('processingText').textContent = text;
  document.getElementById('processingModal').classList.add('active');
  
  // Reset transcription progress
  const progressPanel = document.getElementById('transcriptionProgress');
  if (progressPanel) {
    progressPanel.style.display = showTranscriptionProgress ? 'block' : 'none';
    
    // Reset segment counter
    transcriptionSegmentCount = 0;
    
    // Reset all stats
    const statsToReset = [
      'progressMode', 'progressDuration', 'progressLanguage', 
      'progressChunk', 'progressSegments', 'progressETA',
      'progressBarContainer', 'progressRange'
    ];
    statsToReset.forEach(id => {
      document.getElementById(id)?.style.setProperty('display', 'none');
    });
    
    const fill = document.getElementById('progressBarFill');
    if (fill) fill.style.width = '0%';
    
    const percent = document.getElementById('progressPercent');
    if (percent) percent.textContent = '0%';
    
    const status = document.getElementById('progressStatus');
    if (status) status.textContent = '';
  }
}

function hideProcessingModal() {
  document.getElementById('processingModal').classList.remove('active');
}

function toggleVideoInfoCard() {
  const card = document.getElementById('videoInfoPanel');
  if (card) card.classList.toggle('collapsed');
}

// Tab switching
function switchTab(tabName) {
  // Update buttons
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  // Update content
  document.querySelectorAll('.tab-content').forEach(content => {
    content.classList.toggle('active', content.dataset.tab === tabName);
  });
}

// Toggle summary popover
function toggleSummaryPopover() {
  const popover = document.getElementById('summaryPopover');
  if (popover) {
    popover.style.display = popover.style.display === 'none' ? 'block' : 'none';
  }
}

function renderVideoInfo() {
  const filterBar = document.getElementById('topicFilterBar');
  const filtersEl = document.getElementById('topicFilters');
  const summaryContent = document.getElementById('summaryContent');
  const highlightsTab = document.getElementById('highlightsTab');
  const highlightsBadge = document.getElementById('highlightsBadge');
  const highlightsList = document.getElementById('highlightsList');
  const clipsTab = document.getElementById('clipsTab');
  const clipsBadge = document.getElementById('clipsBadge');
  const clipsList = document.getElementById('clipsList');
  
  if (!state.topics) {
    if (filterBar) filterBar.style.display = 'none';
    if (highlightsTab) highlightsTab.style.display = 'none';
    if (clipsTab) clipsTab.style.display = 'none';
    return;
  }
  
  // Topics as filter buttons
  if (state.topics.topics?.length && filtersEl) {
    filterBar.style.display = 'flex';
    filtersEl.innerHTML = state.topics.topics.map(topic => 
      `<button class="topic-filter" onclick="filterByTopic('${escapeHtml(topic).replace(/'/g, "\\'")}')">${escapeHtml(topic)}</button>`
    ).join('');
  }
  
  // Summary in popover
  if (summaryContent && state.topics.summary) {
    summaryContent.textContent = state.topics.summary;
  }
  
  // Key moments as Highlights tab
  if (state.topics.keyMoments?.length && highlightsList) {
    highlightsTab.style.display = 'flex';
    highlightsBadge.textContent = state.topics.keyMoments.length;
    
    highlightsList.innerHTML = state.topics.keyMoments.map((m, i) => `
      <div class="highlight-item" onclick="seekToTime('${m.time}')">
        <span class="highlight-time">${m.time}</span>
        <div class="highlight-content">
          <div class="highlight-title">${escapeHtml(m.description)}</div>
        </div>
        <div class="highlight-actions">
          <button class="highlight-action" onclick="event.stopPropagation(); addKeyMomentToQueue(${i})" title="Add to queue">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          </button>
        </div>
      </div>
    `).join('');
  } else if (highlightsTab) {
    highlightsTab.style.display = 'none';
  }
  
  // Suggested clips as Clips tab
  if (state.topics.suggestedClips?.length && clipsList) {
    clipsTab.style.display = 'flex';
    clipsBadge.textContent = state.topics.suggestedClips.length;
    
    clipsList.innerHTML = state.topics.suggestedClips.map((clip, i) => {
      const startSecs = parseTimestamp(clip.start);
      const endSecs = parseTimestamp(clip.end);
      const durationMins = !isNaN(startSecs) && !isNaN(endSecs) 
        ? Math.round((endSecs - startSecs) / 60) 
        : '?';
      
      return `
        <div class="clip-row" data-index="${i}">
          <button class="clip-play" onclick="previewClip(${i})" title="Preview">
            <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><polygon points="5 3 19 12 5 21 5 3"/></svg>
          </button>
          <div class="clip-main" onclick="seekToTime('${clip.start}')">
            <div class="clip-row-title">${escapeHtml(clip.title)}</div>
            <div class="clip-row-meta">
              <span class="clip-type ${clip.type || ''}">${clip.type || 'clip'}</span>
              <span class="clip-time-range">${clip.start} → ${clip.end}</span>
              <span class="clip-duration-badge">${durationMins}m</span>
            </div>
          </div>
          <button class="clip-add" onclick="addClipToQueue(${i})" title="Add to queue">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          </button>
        </div>
      `;
    }).join('');
  } else if (clipsTab) {
    clipsTab.style.display = 'none';
  }
}

// Filter segments by topic (search transcript for topic keywords)
function filterByTopic(topic) {
  const searchInput = document.getElementById('transcriptSearch');
  if (searchInput) {
    // Clear any existing filter
    if (state.topicFilter === topic) {
      searchInput.value = '';
      state.topicFilter = null;
      clearSearch();
      // Remove active state from all topic filters
      document.querySelectorAll('.topic-filter').forEach(t => t.classList.remove('active'));
    } else {
      searchInput.value = topic;
      state.topicFilter = topic;
      handleTranscriptSearch({ target: searchInput });
      // Highlight active topic
      document.querySelectorAll('.topic-filter').forEach(t => {
        t.classList.toggle('active', t.textContent.trim() === topic);
      });
    }
  }
}

// Add a key moment to queue as a clip
function addKeyMomentToQueue(index) {
  if (!state.topics?.keyMoments?.[index]) return;
  
  const moment = state.topics.keyMoments[index];
  const startSeconds = parseTimestamp(moment.time);
  if (isNaN(startSeconds)) {
    showToast('Invalid timestamp', 'error');
    return;
  }
  
  // Create a 30-second clip around the key moment (15s before, 15s after)
  const clipStart = Math.max(0, startSeconds - 5);
  const clipEnd = Math.min(videoElement?.duration || startSeconds + 30, startSeconds + 25);
  
  const queueItem = {
    id: Date.now(),
    videoFile: state.selectedVideo,
    start: clipStart,
    end: clipEnd,
    label: moment.description,
    type: 'key-moment'
  };
  
  state.queue.push(queueItem);
  saveProjectState();
  renderQueue();
  showToast(`Added: ${moment.description}`, 'success');
}

// Add all key moments to queue
function addAllKeyMomentsToQueue() {
  if (!state.topics?.keyMoments?.length) return;
  
  let added = 0;
  state.topics.keyMoments.forEach((moment, i) => {
    const startSeconds = parseTimestamp(moment.time);
    if (!isNaN(startSeconds)) {
      const clipStart = Math.max(0, startSeconds - 5);
      const clipEnd = Math.min(videoElement?.duration || startSeconds + 30, startSeconds + 25);
      
      state.queue.push({
        id: Date.now() + i,
        videoFile: state.selectedVideo,
        start: clipStart,
        end: clipEnd,
        label: moment.description,
        type: 'key-moment'
      });
      added++;
    }
  });
  
  saveProjectState();
  renderQueue();
  showToast(`Added ${added} key moments to queue`, 'success');
}

// Preview a suggested clip
function previewClip(index) {
  if (!state.topics?.suggestedClips?.[index]) return;
  
  const clip = state.topics.suggestedClips[index];
  const startSeconds = parseTimestamp(clip.start);
  
  if (!isNaN(startSeconds) && videoElement) {
    videoElement.currentTime = startSeconds;
    videoElement.play();
    showToast(`Playing: ${clip.title}`, 'info');
  }
}

// Add a suggested clip to queue
function addClipToQueue(index) {
  if (!state.topics?.suggestedClips?.[index]) return;
  
  const clip = state.topics.suggestedClips[index];
  const startSeconds = parseTimestamp(clip.start);
  const endSeconds = parseTimestamp(clip.end);
  
  if (isNaN(startSeconds) || isNaN(endSeconds)) {
    showToast('Invalid clip timestamps', 'error');
    return;
  }
  
  const queueItem = {
    id: Date.now(),
    videoFile: state.selectedVideo,
    start: startSeconds,
    end: endSeconds,
    label: clip.title,
    type: 'suggested-clip'
  };
  
  state.queue.push(queueItem);
  saveProjectState();
  renderQueue();
  showToast(`Added: ${clip.title}`, 'success');
}

function seekToTime(timeStr) {
  if (!videoElement) return;
  const seconds = parseTimestamp(timeStr);
  if (!isNaN(seconds)) {
    videoElement.currentTime = seconds;
  }
}

// Upload handler
async function handleUpload(event) {
  const file = event.target.files[0];
  if (!file) return;
  
  await uploadVideoFile(file);
  
  // Reset input
  event.target.value = '';
}

// Upload video with progress tracking (supports large files)
function uploadVideoFile(file) {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append('video', file);
    
    const xhr = new XMLHttpRequest();
    const fileSize = file.size;
    const fileSizeStr = formatFileSize(fileSize);
    
    // Show initial toast
    showToast(`Uploading ${file.name} (${fileSizeStr})...`, 'info', 0); // Persistent toast
    
    // Progress tracking
    xhr.upload.addEventListener('progress', (e) => {
      if (e.lengthComputable) {
        const percent = Math.round((e.loaded / e.total) * 100);
        const uploaded = formatFileSize(e.loaded);
        updateUploadProgress(percent, uploaded, fileSizeStr);
      }
    });
    
    xhr.addEventListener('load', async () => {
      hideUploadProgress();
      if (xhr.status >= 200 && xhr.status < 300) {
        const result = JSON.parse(xhr.responseText);
        showToast(`Uploaded: ${result.filename}`, 'success');
        await loadVideos();
        resolve(result);
      } else {
        const error = JSON.parse(xhr.responseText);
        showToast(`Upload failed: ${error.error || 'Unknown error'}`, 'error');
        reject(new Error(error.error));
      }
    });
    
    xhr.addEventListener('error', () => {
      hideUploadProgress();
      showToast('Upload failed: Network error', 'error');
      reject(new Error('Network error'));
    });
    
    xhr.addEventListener('abort', () => {
      hideUploadProgress();
      showToast('Upload cancelled', 'info');
      reject(new Error('Upload cancelled'));
    });
    
    // Open and send
    xhr.open('POST', '/api/videos/upload');
    xhr.timeout = 30 * 60 * 1000; // 30 minute timeout
    xhr.send(formData);
  });
}

// Format file size helper
function formatFileSize(bytes) {
  if (bytes >= 1024 * 1024 * 1024) {
    return (bytes / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
  } else if (bytes >= 1024 * 1024) {
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  } else if (bytes >= 1024) {
    return (bytes / 1024).toFixed(0) + ' KB';
  }
  return bytes + ' B';
}

// Upload progress UI
let uploadProgressToast = null;

function updateUploadProgress(percent, uploaded, total) {
  let progressEl = document.getElementById('uploadProgress');
  
  if (!progressEl) {
    // Create progress element
    progressEl = document.createElement('div');
    progressEl.id = 'uploadProgress';
    progressEl.className = 'upload-progress';
    progressEl.innerHTML = `
      <div class="upload-progress-header">
        <span class="upload-progress-title">Uploading video...</span>
        <span class="upload-progress-percent">0%</span>
      </div>
      <div class="upload-progress-bar">
        <div class="upload-progress-fill"></div>
      </div>
      <div class="upload-progress-info">0 MB / 0 MB</div>
    `;
    document.body.appendChild(progressEl);
  }
  
  progressEl.querySelector('.upload-progress-percent').textContent = `${percent}%`;
  progressEl.querySelector('.upload-progress-fill').style.width = `${percent}%`;
  progressEl.querySelector('.upload-progress-info').textContent = `${uploaded} / ${total}`;
  progressEl.classList.add('visible');
}

function hideUploadProgress() {
  const progressEl = document.getElementById('uploadProgress');
  if (progressEl) {
    progressEl.classList.remove('visible');
    setTimeout(() => progressEl.remove(), 300);
  }
}

// Video List
async function loadVideos() {
  try {
    const response = await fetch('/api/videos');
    const videos = await response.json();
    
    // Fetch status for each video
    state.videos = await Promise.all(videos.map(async video => {
      try {
        const statusRes = await fetch(`/api/status/${encodeURIComponent(video.filename)}`);
        const status = await statusRes.json();
        return { 
          ...video, 
          ...status,
          modifiedDate: video.modified ? new Date(video.modified).getTime() : null
        };
      } catch {
        return {
          ...video,
          modifiedDate: video.modified ? new Date(video.modified).getTime() : null
        };
      }
    }));
    
    renderVideoList();
  } catch (err) {
    showToast('Failed to load videos', 'error');
  }
}

// Refresh and rename videos to kebab-case
async function refreshAndRenameVideos() {
  const btn = document.getElementById('refreshBtn');
  if (btn) {
    btn.disabled = true;
    btn.classList.add('spinning');
  }
  
  try {
    const response = await fetch('/api/videos/refresh', { method: 'POST' });
    const result = await response.json();
    
    if (result.renamed && result.renamed.length > 0) {
      showToast(`Renamed ${result.renamed.length} file(s) to kebab-case`, 'success');
    } else {
      showToast('All files already have valid names', 'info');
    }
    
    // Reload video list
    await loadVideos();
    
  } catch (err) {
    showToast('Failed to refresh videos', 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.classList.remove('spinning');
    }
  }
}

function renderVideoList(filter = '') {
  const container = document.getElementById('videoList');
  const countEl = document.getElementById('videoCount');
  
  let filtered = state.videos.filter(v => 
    v.filename.toLowerCase().includes(filter.toLowerCase())
  );
  
  // Sort videos
  filtered = sortVideos(filtered);
  
  // Update counts
  if (countEl) {
    countEl.innerHTML = `<span class="count-number">${filtered.length}</span> video${filtered.length !== 1 ? 's' : ''}`;
  }
  
  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="40" height="40">
            <polygon points="23 7 16 12 23 17 23 7"/>
            <rect x="1" y="5" width="15" height="14" rx="2" ry="2"/>
          </svg>
        </div>
        <span>${filter ? 'No videos match your search' : 'No videos found'}</span>
        ${!filter ? '<p class="empty-state-hint">Upload or drag a video to get started</p>' : ''}
      </div>
    `;
    return;
  }
  
  container.innerHTML = filtered.map(video => `
    <div class="video-item ${state.selectedVideo === video.filename ? 'active' : ''}" 
         onclick="selectVideo('${escapeHtml(video.filename)}')"
         title="${escapeHtml(video.filename)}">
      <div class="video-item-thumbnail">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="20" height="20">
          <polygon points="5 3 19 12 5 21 5 3"/>
        </svg>
        <span class="duration-badge">${formatDuration(video.duration)}</span>
      </div>
      <div class="video-item-content">
        <div class="video-item-name">${escapeHtml(video.filename)}</div>
        <div class="video-item-meta">
          <span title="File size">${formatFileSize(video.size)}</span>
          ${video.modifiedDate ? `<span title="Modified">${formatRelativeDate(video.modifiedDate)}</span>` : ''}
        </div>
        ${video.hasTranscript || video.hasTopics ? `
          <div class="video-item-status">
            ${video.hasTranscript ? '<span class="status-badge transcript">Transcript</span>' : ''}
            ${video.hasTopics ? '<span class="status-badge topics">Topics</span>' : ''}
          </div>
        ` : ''}
      </div>
      <div class="video-item-actions" onclick="event.stopPropagation()">
        <button title="Video info" onclick="showVideoInfo('${escapeHtml(video.filename)}')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="12" height="12">
            <circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>
          </svg>
        </button>
        <button class="delete" title="Delete video" onclick="deleteVideo('${escapeHtml(video.filename)}')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="12" height="12">
            <polyline points="3 6 5 6 21 6"/><path d="m19 6-.867 12.142A2 2 0 0 1 16.138 20H7.862a2 2 0 0 1-1.995-1.858L5 6m5 0V4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v2"/>
          </svg>
        </button>
      </div>
    </div>
  `).join('');
}

function sortVideos(videos) {
  return [...videos].sort((a, b) => {
    let comparison = 0;
    
    switch (state.videoSortBy) {
      case 'name':
        comparison = a.filename.localeCompare(b.filename);
        break;
      case 'date':
        comparison = (b.modifiedDate || 0) - (a.modifiedDate || 0);
        break;
      case 'duration':
        comparison = (b.duration || 0) - (a.duration || 0);
        break;
      case 'size':
        comparison = (b.size || 0) - (a.size || 0);
        break;
      default:
        comparison = a.filename.localeCompare(b.filename);
    }
    
    return state.videoSortAsc ? comparison : -comparison;
  });
}

function formatRelativeDate(timestamp) {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  const now = new Date();
  const diff = now - date;
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days}d ago`;
  if (days < 30) return `${Math.floor(days / 7)}w ago`;
  if (days < 365) return `${Math.floor(days / 30)}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
}

function showVideoInfo(filename) {
  const video = state.videos.find(v => v.filename === filename);
  if (!video) return;
  
  showToast(`${video.filename}\nDuration: ${formatDuration(video.duration)}\nSize: ${formatFileSize(video.size)}`, 'info');
}

async function deleteVideo(filename) {
  if (!confirm(`Delete "${filename}"?\n\nThis will also remove associated transcript and topics.`)) {
    return;
  }
  
  try {
    const response = await fetch(`/api/videos/${encodeURIComponent(filename)}`, {
      method: 'DELETE'
    });
    
    if (!response.ok) {
      throw new Error('Failed to delete video');
    }
    
    // Remove from state
    state.videos = state.videos.filter(v => v.filename !== filename);
    
    // If this was the selected video, clear selection
    if (state.selectedVideo === filename) {
      state.selectedVideo = null;
      document.getElementById('videoContainer').innerHTML = '<div class="empty-state">Select a video to begin</div>';
      document.getElementById('videoControls').style.display = 'none';
      document.getElementById('segmentsList').innerHTML = '<div class="empty-state">Select a video to view segments</div>';
    }
    
    renderVideoList();
    showToast('Video deleted', 'success');
  } catch (err) {
    showToast('Failed to delete video: ' + err.message, 'error');
  }
}

async function selectVideo(filename) {
  state.selectedVideo = filename;
  state.topics = null;
  state.topicFilter = null;
  
  // Clear I/O points when switching videos
  state.inPoint = null;
  state.outPoint = null;
  
  // Clear search when switching videos
  clearSearch();
  
  renderVideoList();
  
  // Reset topics UI
  const filterBar = document.getElementById('topicFilterBar');
  const highlightsTab = document.getElementById('highlightsTab');
  const clipsTab = document.getElementById('clipsTab');
  if (filterBar) filterBar.style.display = 'none';
  if (highlightsTab) highlightsTab.style.display = 'none';
  if (clipsTab) clipsTab.style.display = 'none';
  
  // Switch to transcript tab
  switchTab('transcript');
  
  // Load video player
  const container = document.getElementById('videoContainer');
  container.innerHTML = `<video id="mainVideo"></video>`;
  videoElement = document.getElementById('mainVideo');
  videoElement.src = `/videos/${encodeURIComponent(filename)}`;
  
  // Video events
  videoElement.addEventListener('loadedmetadata', () => {
    document.getElementById('totalTime').textContent = formatDuration(videoElement.duration);
    document.getElementById('videoControls').style.display = 'block';
    updateIOPointsDisplay();
  });
  
  videoElement.addEventListener('timeupdate', updateVideoProgress);
  videoElement.addEventListener('play', () => showPlayIcon(false));
  videoElement.addEventListener('pause', () => showPlayIcon(true));
  
  // Load transcript and topics
  await Promise.all([
    loadTranscript(filename),
    loadTopics(filename)
  ]);
  
  saveProjectState();
}

async function loadTranscript(filename) {
  try {
    const response = await fetch(`/api/transcripts/${encodeURIComponent(filename)}`);
    state.transcript = await response.json();
    renderSegments();
    renderTimelineSegments();
  } catch (err) {
    state.transcript = { segments: [] };
    renderSegments();
  }
}

async function loadTopics(filename) {
  try {
    const response = await fetch(`/api/topics/${encodeURIComponent(filename)}`);
    state.topics = await response.json();
    renderVideoInfo();
  } catch (err) {
    state.topics = null;
  }
}

// Video Player Controls
function togglePlayPause() {
  if (!videoElement) return;
  if (videoElement.paused) {
    videoElement.play();
  } else {
    videoElement.pause();
  }
}

function showPlayIcon(show) {
  document.getElementById('playIcon').style.display = show ? 'block' : 'none';
  document.getElementById('pauseIcon').style.display = show ? 'none' : 'block';
}

function toggleMute() {
  if (!videoElement) return;
  videoElement.muted = !videoElement.muted;
  
  // Update mute button icons
  const volumeIcon = document.getElementById('volumeIcon');
  const mutedIcon = document.getElementById('mutedIcon');
  if (volumeIcon && mutedIcon) {
    volumeIcon.style.display = videoElement.muted ? 'none' : 'block';
    mutedIcon.style.display = videoElement.muted ? 'block' : 'none';
  }
}

function handleVolumeChange(e) {
  if (!videoElement) return;
  videoElement.volume = e.target.value;
}

function handleTimelineClick(e) {
  if (!videoElement) return;
  const rect = e.currentTarget.getBoundingClientRect();
  const percent = (e.clientX - rect.left) / rect.width;
  videoElement.currentTime = percent * videoElement.duration;
}

function updateVideoProgress() {
  if (!videoElement) return;
  const percent = (videoElement.currentTime / videoElement.duration) * 100;
  document.getElementById('timelineProgress').style.width = `${percent}%`;
  document.getElementById('currentTime').textContent = formatDuration(videoElement.currentTime);
  
  // Update timeline thumb position
  const thumb = document.getElementById('timelineThumb');
  if (thumb) {
    thumb.style.left = `${percent}%`;
  }
  
  // Highlight current segment
  highlightCurrentSegment();
  
  // Karaoke word highlighting
  highlightCurrentWord();
}

function highlightCurrentSegment() {
  if (!videoElement || !state.transcript.segments.length) return;
  
  const currentTime = videoElement.currentTime;
  const segments = document.querySelectorAll('.segment-item');
  
  segments.forEach((el, index) => {
    const seg = state.transcript.segments[index];
    if (seg && currentTime >= seg.start && currentTime <= seg.end) {
      el.classList.add('current');
    } else {
      el.classList.remove('current');
    }
  });
}

// Segments
function renderSegments() {
  const container = document.getElementById('segmentsList');
  
  if (!state.selectedVideo) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="40" height="40">
            <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>
            <line x1="9" y1="3" x2="9" y2="21"/>
          </svg>
        </div>
        <span>No video selected</span>
        <span class="empty-state-hint">Select a video from the left panel</span>
      </div>
    `;
    return;
  }
  
  if (state.transcript.segments.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="40" height="40">
            <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/>
            <path d="M19 10v2a7 7 0 0 1-14 0v-2"/>
            <line x1="12" y1="19" x2="12" y2="23"/>
          </svg>
        </div>
        <span>No segments yet</span>
        <span class="empty-state-hint">Click "Transcribe" to generate segments from audio</span>
        <span class="empty-state-hint">Or click "Add Segment" to create manually</span>
      </div>
    `;
    return;
  }
  
  container.innerHTML = state.transcript.segments.map((seg, index) => {
    const inQueue = isSegmentInQueue(index);
    const isSearchMatch = state.searchMatches.includes(index);
    const isCurrentMatch = isSearchMatch && state.searchMatches[state.currentSearchIndex] === index;
    
    // Build CSS classes
    let classes = 'segment-item';
    if (inQueue) classes += ' in-queue';
    if (isSearchMatch) classes += ' search-match';
    if (isCurrentMatch) classes += ' search-current';
    
    // Use word-level rendering for karaoke if words are available
    const displayText = seg.words && seg.words.length > 0
      ? renderSegmentTextWithWords(seg, index)
      : (seg.text ? (state.searchQuery ? highlightSearchText(seg.text) : escapeHtml(seg.text)) : '');
    
    return `
      <div class="${classes}" data-index="${index}" role="listitem">
        <button class="segment-add-btn" onclick="handleSegmentClick(event, ${index})" 
                title="${inQueue ? 'Already in queue' : 'Add to queue (Shift+click for range)'}"
                aria-label="${inQueue ? 'Already in queue' : 'Add segment to queue'}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14" aria-hidden="true">
            ${inQueue ? '<polyline points="20 6 9 17 4 12"/>' : '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>'}
          </svg>
        </button>
        <div class="segment-content" onclick="seekToSegment(${index})" tabindex="0" role="button" 
             onkeypress="if(event.key==='Enter')seekToSegment(${index})">
          <div class="segment-time">${formatDuration(seg.start)} → ${formatDuration(seg.end)}</div>
          ${displayText ? `<div class="segment-text">${displayText}</div>` : ''}
        </div>
      </div>
    `;
  }).join('');
}

function renderTimelineSegments() {
  const container = document.getElementById('timelineSegments');
  if (!videoElement || !state.transcript.segments.length) {
    container.innerHTML = '';
    return;
  }
  
  const duration = videoElement.duration;
  container.innerHTML = state.transcript.segments.map(seg => {
    const left = (seg.start / duration) * 100;
    const width = ((seg.end - seg.start) / duration) * 100;
    return `<div class="timeline-segment" style="left: ${left}%; width: ${width}%"></div>`;
  }).join('');
}

function seekToSegment(index) {
  if (!videoElement) return;
  const seg = state.transcript.segments[index];
  if (seg) {
    videoElement.currentTime = seg.start;
  }
}

// Segment Modal
function openAddSegmentModal() {
  if (!state.selectedVideo) {
    showToast('Select a video first', 'error');
    return;
  }
  
  document.getElementById('segmentModalTitle').textContent = 'Add Segment';
  document.getElementById('segmentStart').value = formatDuration(videoElement?.currentTime || 0);
  document.getElementById('segmentEnd').value = '';
  document.getElementById('segmentLabel').value = '';
  document.getElementById('segmentModal').classList.add('active');
}

function closeSegmentModal() {
  document.getElementById('segmentModal').classList.remove('active');
}

function saveSegment() {
  const startStr = document.getElementById('segmentStart').value;
  const endStr = document.getElementById('segmentEnd').value;
  const label = document.getElementById('segmentLabel').value;
  
  const start = parseTimestamp(startStr);
  const end = parseTimestamp(endStr);
  
  if (isNaN(start) || isNaN(end) || start >= end) {
    showToast('Invalid time range', 'error');
    return;
  }
  
  state.transcript.segments.push({ start, end, text: label });
  state.transcript.segments.sort((a, b) => a.start - b.start);
  
  // Save to server
  fetch(`/api/transcripts/${encodeURIComponent(state.selectedVideo)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(state.transcript)
  });
  
  renderSegments();
  renderTimelineSegments();
  closeSegmentModal();
  showToast('Segment added', 'success');
}

// Queue Management
function isSegmentInQueue(segmentIndex) {
  return state.queue.some(item => {
    if (item.videoFile !== state.selectedVideo) return false;
    if (item.segmentIndices) {
      return item.segmentIndices.includes(segmentIndex);
    }
    return item.segmentIndex === segmentIndex;
  });
}

function findAdjacentQueueItem(segmentIndex) {
  return state.queue.find(item => {
    if (item.videoFile !== state.selectedVideo) return false;
    const indices = item.segmentIndices || [item.segmentIndex];
    const min = Math.min(...indices);
    const max = Math.max(...indices);
    return segmentIndex === min - 1 || segmentIndex === max + 1;
  });
}

function handleSegmentClick(event, index) {
  event.stopPropagation();
  
  if (event.shiftKey && state.lastClickedSegmentIndex !== null) {
    // Shift+click: add range as single merged item
    const startIdx = Math.min(state.lastClickedSegmentIndex, index);
    const endIdx = Math.max(state.lastClickedSegmentIndex, index);
    
    const indicesToAdd = [];
    for (let i = startIdx; i <= endIdx; i++) {
      if (!isSegmentInQueue(i)) {
        indicesToAdd.push(i);
      }
    }
    
    if (indicesToAdd.length > 0) {
      const segments = state.transcript.segments;
      const firstSeg = segments[indicesToAdd[0]];
      const lastSeg = segments[indicesToAdd[indicesToAdd.length - 1]];
      
      let combinedText = '';
      if (indicesToAdd.length <= 2) {
        combinedText = indicesToAdd.map(i => segments[i].text || '').filter(Boolean).join(' ');
      } else {
        const first = firstSeg.text?.substring(0, 40) || '';
        const last = lastSeg.text?.substring(0, 40) || '';
        combinedText = `${first}... [${indicesToAdd.length} segments]`;
      }
      
      state.queue.push({
        id: state.nextQueueId++,
        videoFile: state.selectedVideo,
        segmentIndex: indicesToAdd[0],
        segmentIndices: indicesToAdd,
        start: firstSeg.start,
        end: lastSeg.end,
        text: combinedText
      });
      
      showToast(`Added ${indicesToAdd.length} segments as one clip`, 'success');
      renderSegments();
      renderQueue();
    } else {
      showToast('All segments in range already in queue', 'info');
    }
  } else {
    // Regular click: add single or merge with adjacent
    addSegmentToQueue(index);
  }
  
  state.lastClickedSegmentIndex = index;
}

function addSegmentToQueue(index) {
  if (isSegmentInQueue(index)) {
    showToast('Segment already in queue', 'info');
    return;
  }
  
  const seg = state.transcript.segments[index];
  
  // Check for adjacent item to merge with
  const adjacentItem = findAdjacentQueueItem(index);
  
  if (adjacentItem) {
    // Merge with existing item
    const indices = adjacentItem.segmentIndices || [adjacentItem.segmentIndex];
    indices.push(index);
    indices.sort((a, b) => a - b);
    adjacentItem.segmentIndices = indices;
    
    // Update range
    const segments = state.transcript.segments;
    const firstSeg = segments[indices[0]];
    const lastSeg = segments[indices[indices.length - 1]];
    adjacentItem.start = firstSeg.start;
    adjacentItem.end = lastSeg.end;
    adjacentItem.segmentIndex = indices[0];
    
    // Update text
    if (indices.length <= 2) {
      adjacentItem.text = indices.map(i => segments[i].text || '').filter(Boolean).join(' ');
    } else {
      adjacentItem.text = `${firstSeg.text?.substring(0, 40) || ''}... [${indices.length} segments]`;
    }
    
    showToast('Merged with adjacent clip', 'success');
  } else {
    // Create new item
    state.queue.push({
      id: state.nextQueueId++,
      videoFile: state.selectedVideo,
      segmentIndex: index,
      segmentIndices: [index],
      start: seg.start,
      end: seg.end,
      text: seg.text || ''
    });
    showToast('Added to queue', 'success');
  }
  
  renderSegments();
  renderQueue();
  saveProjectState();
}

function addAllToQueue() {
  if (!state.selectedVideo || state.transcript.segments.length === 0) {
    showToast('No segments to add', 'error');
    return;
  }
  
  const indicesToAdd = [];
  state.transcript.segments.forEach((seg, index) => {
    if (!isSegmentInQueue(index)) {
      indicesToAdd.push(index);
    }
  });
  
  if (indicesToAdd.length === 0) {
    showToast('All segments already in queue', 'info');
    return;
  }
  
  // Add as single merged item
  const segments = state.transcript.segments;
  const firstSeg = segments[indicesToAdd[0]];
  const lastSeg = segments[indicesToAdd[indicesToAdd.length - 1]];
  
  state.queue.push({
    id: state.nextQueueId++,
    videoFile: state.selectedVideo,
    segmentIndex: indicesToAdd[0],
    segmentIndices: indicesToAdd,
    start: firstSeg.start,
    end: lastSeg.end,
    text: `${indicesToAdd.length} segments from ${state.selectedVideo}`
  });
  
  showToast(`Added ${indicesToAdd.length} segments as one clip`, 'success');
  renderSegments();
  renderQueue();
  saveProjectState();
}

function removeFromQueue(id) {
  state.queue = state.queue.filter(item => item.id !== id);
  state.selectedQueueItems.delete(id);
  renderSegments();
  renderQueue();
  saveProjectState();
}

function toggleQueueItemSelection(id) {
  if (state.selectedQueueItems.has(id)) {
    state.selectedQueueItems.delete(id);
  } else {
    state.selectedQueueItems.add(id);
  }
  renderQueue();
}

function renderQueue() {
  const container = document.getElementById('queueList');
  const countEl = document.getElementById('queueCount');
  const actionsEl = document.getElementById('queueHeaderActions');
  const summaryEl = document.getElementById('queueSummary');
  const totalDurationEl = document.getElementById('queueTotalDuration');
  
  if (!container) return;
  
  if (countEl) countEl.textContent = state.queue.length;
  
  // Show/hide header actions and summary
  if (actionsEl) {
    actionsEl.style.display = state.queue.length > 0 ? 'flex' : 'none';
  }
  if (summaryEl) {
    summaryEl.style.display = state.queue.length > 0 ? 'flex' : 'none';
    if (totalDurationEl) {
      const totalDuration = state.queue.reduce((sum, item) => sum + (item.end - item.start), 0);
      totalDurationEl.textContent = formatDuration(totalDuration);
    }
  }
  
  if (state.queue.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="32" height="32">
            <rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/>
            <rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/>
          </svg>
        </div>
        <span>No clips in queue</span>
        <span class="empty-state-hint">Click + on segments to add</span>
      </div>
    `;
    return;
  }
  
  container.innerHTML = state.queue.map((item, index) => {
    const duration = item.end - item.start;
    const durationStr = formatDuration(duration);
    const isMerged = item.segmentIndices && item.segmentIndices.length > 1;
    const segmentCount = item.segmentIndices ? item.segmentIndices.length : 1;
    const timeRange = `${formatTimestamp(item.start)} → ${formatTimestamp(item.end)}`;
    const itemTitle = item.label || item.text || 'Clip';
    const title = isMerged ? `${segmentCount} merged` : truncateText(itemTitle, 30);
    
    return `
      <div class="queue-row ${isMerged ? 'merged' : ''}" 
           role="listitem"
           draggable="true"
           data-id="${item.id}"
           ondragstart="handleQueueDragStart(event, ${item.id})"
           ondragover="handleQueueDragOver(event, this)"
           ondragleave="handleQueueDragLeave(event, this)"
           ondrop="handleQueueDrop(event, ${item.id})">
        <span class="queue-row-num">${index + 1}</span>
        <button class="queue-row-play" onclick="event.stopPropagation(); seekToTime('${formatTimestamp(item.start)}')" title="Preview">
          <svg viewBox="0 0 24 24" fill="currentColor" width="10" height="10">
            <polygon points="5 3 19 12 5 21 5 3"/>
          </svg>
        </button>
        <div class="queue-row-info">
          <span class="queue-row-title" title="${escapeHtml(itemTitle)}">${escapeHtml(title)}</span>
          <span class="queue-row-meta">${timeRange} · ${durationStr}</span>
        </div>
        <button class="queue-row-remove" onclick="event.stopPropagation(); removeFromQueue(${item.id})" title="Remove">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="12" height="12">
            <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>
      </div>
    `;
  }).join('');
}

// Move queue item up or down
function moveQueueItem(id, direction) {
  const index = state.queue.findIndex(item => item.id === id);
  if (index === -1) return;
  
  const newIndex = direction === 'up' ? index - 1 : index + 1;
  if (newIndex < 0 || newIndex >= state.queue.length) return;
  
  // Swap items
  [state.queue[index], state.queue[newIndex]] = [state.queue[newIndex], state.queue[index]];
  renderQueue();
}

// Select all queue items
function selectAllQueueItems() {
  if (state.selectedQueueItems.size === state.queue.length) {
    // Deselect all if all are selected
    state.selectedQueueItems.clear();
  } else {
    // Select all
    state.queue.forEach(item => state.selectedQueueItems.add(item.id));
  }
  renderQueue();
}

// Format duration helper
function formatDuration(seconds) {
  if (seconds >= 3600) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  } else if (seconds >= 60) {
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  } else {
    return `${Math.round(seconds)}s`;
  }
}

// Format timestamp (seconds to MM:SS or HH:MM:SS)
function formatTimestamp(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

// Truncate text helper
function truncateText(text, maxLength) {
  if (text.length <= maxLength) return text;
  return text.slice(0, maxLength - 3) + '...';
}

// Queue drag and drop reordering
let draggedQueueItemId = null;

function handleQueueDragStart(e, id) {
  draggedQueueItemId = id;
  e.target.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
}

function handleQueueDragOver(e, el) {
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  if (el && !el.classList.contains('dragging')) {
    el.classList.add('drag-over');
  }
}

function handleQueueDragLeave(e, el) {
  if (el) {
    el.classList.remove('drag-over');
  }
}

function handleQueueDrop(e, targetId) {
  e.preventDefault();
  
  // Remove all drag-over states
  document.querySelectorAll('.queue-row.drag-over').forEach(el => el.classList.remove('drag-over'));
  
  if (draggedQueueItemId === null || draggedQueueItemId === targetId) return;
  
  const draggedIndex = state.queue.findIndex(item => item.id === draggedQueueItemId);
  const targetIndex = state.queue.findIndex(item => item.id === targetId);
  
  if (draggedIndex === -1 || targetIndex === -1) return;
  
  // Remove dragged item and insert at new position
  const [draggedItem] = state.queue.splice(draggedIndex, 1);
  state.queue.splice(targetIndex, 0, draggedItem);
  
  renderQueue();
  draggedQueueItemId = null;
}

// Crop slider preview for 9:16
function updateCropSliderPreview() {
  const preview = document.getElementById('cropPreviewWindow');
  if (!preview) return;
  
  // 9:16 from 16:9 source means we crop roughly 56.25% of width (9/16 = 0.5625)
  // The window width represents what portion of the source we're keeping
  const windowWidth = 35; // percentage of strip width
  const maxPosition = 100 - windowWidth;
  const position = (state.cropSliderValue / 100) * maxPosition;
  
  preview.style.width = `${windowWidth}%`;
  preview.style.left = `${position}%`;
}

// Update preview video crop position live
function updatePreviewCropPosition() {
  const video = document.getElementById('previewVideo');
  const aspectLabel = document.getElementById('previewAspectLabel');
  
  if (state.exportAspect === '9:16' && video) {
    video.style.objectPosition = `${state.cropSliderValue}% center`;
    if (aspectLabel) {
      aspectLabel.textContent = `9:16 • ${state.cropSliderValue}%`;
    }
  }
}

// Preview
let previewState = {
  clips: [],
  currentIndex: 0,
  isPlaying: false,
  timeUpdateHandler: null
};

function openPreview() {
  const items = state.selectedQueueItems.size > 0 
    ? state.queue.filter(item => state.selectedQueueItems.has(item.id))
    : state.queue;
  
  if (items.length === 0) {
    showToast('No clips to preview', 'error');
    return;
  }
  
  previewState.clips = items;
  previewState.currentIndex = 0;
  
  // Apply aspect ratio preview
  const wrapper = document.getElementById('previewVideoWrapper');
  const video = document.getElementById('previewVideo');
  wrapper.dataset.aspect = state.exportAspect;
  
  // Show/hide preview crop slider for 9:16
  const previewSliderContainer = document.getElementById('previewCropSlider');
  if (previewSliderContainer) {
    if (state.exportAspect === '9:16') {
      previewSliderContainer.style.display = 'block';
      // Sync slider values
      document.getElementById('previewCropRange').value = state.cropSliderValue;
      document.getElementById('previewCropValue').textContent = `${state.cropSliderValue}%`;
    } else {
      previewSliderContainer.style.display = 'none';
    }
  }
  
  // For 9:16, use slider value for custom position
  if (state.exportAspect === '9:16') {
    const cropPercent = state.cropSliderValue;
    video.style.objectPosition = `${cropPercent}% center`;
    wrapper.dataset.crop = 'custom';
  } else {
    wrapper.dataset.crop = state.exportCropPosition;
    video.style.objectPosition = '';
  }
  
  // Show aspect label
  const aspectLabel = document.getElementById('previewAspectLabel');
  if (state.exportAspect === 'original') {
    aspectLabel.textContent = '';
  } else if (state.exportAspect === '9:16') {
    aspectLabel.textContent = `9:16 • ${state.cropSliderValue}%`;
  } else {
    aspectLabel.textContent = `${state.exportAspect} • ${state.exportCropPosition}`;
  }
  
  document.getElementById('previewModal').classList.add('active');
  loadPreviewClip();
}

function closePreview() {
  document.getElementById('previewModal').classList.remove('active');
  const video = document.getElementById('previewVideo');
  
  // Remove event listener
  if (previewState.timeUpdateHandler) {
    video.removeEventListener('timeupdate', previewState.timeUpdateHandler);
    previewState.timeUpdateHandler = null;
  }
  
  video.pause();
  video.src = '';
}

function loadPreviewClip() {
  const clip = previewState.clips[previewState.currentIndex];
  if (!clip) return;
  
  const video = document.getElementById('previewVideo');
  
  // Remove old timeupdate listener
  if (previewState.timeUpdateHandler) {
    video.removeEventListener('timeupdate', previewState.timeUpdateHandler);
  }
  
  video.src = `/videos/${encodeURIComponent(clip.videoFile)}#t=${clip.start},${clip.end}`;
  
  document.getElementById('previewClipInfo').textContent = 
    `Clip ${previewState.currentIndex + 1} of ${previewState.clips.length}`;
  
  video.addEventListener('loadedmetadata', () => {
    video.currentTime = clip.start;
  }, { once: true });
  
  // Create new timeupdate handler for this clip
  previewState.timeUpdateHandler = () => {
    if (video.currentTime >= clip.end) {
      video.pause();
      if (previewState.currentIndex < previewState.clips.length - 1) {
        setTimeout(() => {
          previewState.currentIndex++;
          loadPreviewClip();
          document.getElementById('previewVideo').play();
        }, 500);
      }
    }
  };
  
  video.addEventListener('timeupdate', previewState.timeUpdateHandler);
}

function previewTogglePlay() {
  const video = document.getElementById('previewVideo');
  if (video.paused) {
    video.play();
  } else {
    video.pause();
  }
}

function previewPrev() {
  if (previewState.currentIndex > 0) {
    previewState.currentIndex--;
    loadPreviewClip();
  }
}

function previewNext() {
  if (previewState.currentIndex < previewState.clips.length - 1) {
    previewState.currentIndex++;
    loadPreviewClip();
  }
}

// Export
async function startExport() {
  const items = state.selectedQueueItems.size > 0 
    ? state.queue.filter(item => state.selectedQueueItems.has(item.id))
    : state.queue;
  
  if (items.length === 0) {
    showToast('No clips to export', 'error');
    return;
  }
  
  const modal = document.getElementById('exportModal');
  const progressFill = document.getElementById('exportProgressFill');
  const progressText = document.getElementById('exportProgressText');
  
  modal.classList.add('active');
  progressFill.style.width = '0%';
  
  try {
    if (state.exportMode === 'single') {
      await exportMerged(items, progressFill, progressText);
    } else {
      await exportSeparate(items, progressFill, progressText);
    }
    
    progressFill.style.width = '100%';
    progressText.textContent = 'Complete!';
    
    setTimeout(() => {
      modal.classList.remove('active');
    }, 1500);
  } catch (err) {
    progressText.textContent = `Error: ${err.message}`;
    setTimeout(() => {
      modal.classList.remove('active');
    }, 3000);
  }
}

async function exportMerged(items, progressFill, progressText) {
  progressText.textContent = 'Processing clips...';
  progressFill.style.width = '20%';
  
  const filename = document.getElementById('exportFilename').value || 'merged-clip';
  const segments = items.map(item => ({
    videoFile: item.videoFile,
    start: item.start,
    end: item.end
  }));
  
  // For 9:16, use slider value; for others use button position
  const cropPosition = state.exportAspect === '9:16' 
    ? state.cropSliderValue 
    : state.exportCropPosition;
  
  // Get censor timings if enabled
  const censorTimings = getCensorTimings();
  
  const response = await fetch('/api/export-clip-merged', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ 
      segments, 
      format: state.exportFormat, 
      filename,
      aspectRatio: state.exportAspect,
      cropPosition: cropPosition,
      censorTimings: state.censorEnabled ? censorTimings : [],
      censorMode: state.censorMode
    })
  });
  
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Export failed');
  }
  
  progressFill.style.width = '80%';
  progressText.textContent = 'Downloading...';
  
  const blob = await response.blob();
  downloadBlob(blob, `${filename}.${state.exportFormat}`);
}

async function exportSeparate(items, progressFill, progressText) {
  const total = items.length;
  let completed = 0;
  
  // For 9:16, use slider value; for others use button position
  const cropPosition = state.exportAspect === '9:16' 
    ? state.cropSliderValue 
    : state.exportCropPosition;
  
  // Get censor timings if enabled
  const censorTimings = getCensorTimings();
  
  for (const item of items) {
    progressText.textContent = `Exporting ${completed + 1} of ${total}...`;
    progressFill.style.width = `${(completed / total) * 80}%`;
    
    // Filter censor timings to only those within this clip's time range
    const clipCensorTimings = state.censorEnabled 
      ? censorTimings.filter(t => t.start >= item.start && t.end <= item.end)
          .map(t => ({ ...t, start: t.start - item.start, end: t.end - item.start }))
      : [];
    
    const response = await fetch('/api/export-clip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        videoFile: item.videoFile,
        startTime: item.start,
        endTime: item.end,
        format: state.exportFormat,
        aspectRatio: state.exportAspect,
        cropPosition: cropPosition,
        censorTimings: clipCensorTimings,
        censorMode: state.censorMode
      })
    });
    
    if (!response.ok) continue;
    
    const blob = await response.blob();
    const name = item.videoFile.replace(/\.[^.]+$/, '');
    downloadBlob(blob, `${name}-${formatDuration(item.start).replace(/:/g, '-')}.${state.exportFormat}`);
    
    completed++;
    await new Promise(r => setTimeout(r, 300));
  }
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// Utilities
function formatDuration(seconds) {
  if (!seconds || isNaN(seconds)) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function parseTimestamp(str) {
  if (!str) return NaN;
  const parts = str.split(':').map(Number);
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  } else if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return parseFloat(str);
}

function formatFileSize(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  return (bytes / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
}

function escapeHtml(str) {
  if (!str) return '';
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  toast.setAttribute('role', 'alert');
  container.appendChild(toast);
  
  // Auto-remove with animation
  setTimeout(() => {
    toast.classList.add('hiding');
    setTimeout(() => {
      toast.remove();
    }, 300);
  }, 3000);
}

// ===========================================
// I/O POINT MARKING
// ===========================================

function setInPoint() {
  if (!videoElement) {
    showToast('Select a video first', 'error');
    return;
  }
  state.inPoint = videoElement.currentTime;
  
  // If out point is before in point, clear it
  if (state.outPoint !== null && state.outPoint <= state.inPoint) {
    state.outPoint = null;
  }
  
  updateIOPointsDisplay();
  showToast(`In point: ${formatDuration(state.inPoint)}`, 'success');
  saveProjectState();
}

function setOutPoint() {
  if (!videoElement) {
    showToast('Select a video first', 'error');
    return;
  }
  state.outPoint = videoElement.currentTime;
  
  // If in point is after out point, clear it
  if (state.inPoint !== null && state.inPoint >= state.outPoint) {
    state.inPoint = null;
  }
  
  updateIOPointsDisplay();
  showToast(`Out point: ${formatDuration(state.outPoint)}`, 'success');
  saveProjectState();
}

function clearIOPoint(type) {
  if (type === 'in') {
    state.inPoint = null;
  } else {
    state.outPoint = null;
  }
  updateIOPointsDisplay();
  saveProjectState();
}

function clearIOPoints() {
  state.inPoint = null;
  state.outPoint = null;
  updateIOPointsDisplay();
  showToast('I/O points cleared', 'info');
  saveProjectState();
}

function updateIOPointsDisplay() {
  const inTimeEl = document.getElementById('inPointTime');
  const outTimeEl = document.getElementById('outPointTime');
  const durationEl = document.getElementById('ioDuration');
  const addBtn = document.getElementById('addIoSegmentBtn');
  const timeline = document.getElementById('timeline');
  
  // Update time displays
  if (inTimeEl) {
    inTimeEl.textContent = state.inPoint !== null ? formatDuration(state.inPoint) : '--:--';
  }
  if (outTimeEl) {
    outTimeEl.textContent = state.outPoint !== null ? formatDuration(state.outPoint) : '--:--';
  }
  
  // Update duration
  if (durationEl) {
    if (state.inPoint !== null && state.outPoint !== null) {
      const duration = state.outPoint - state.inPoint;
      durationEl.textContent = formatDuration(duration);
    } else {
      durationEl.textContent = '--:--';
    }
  }
  
  // Enable/disable add button
  if (addBtn) {
    addBtn.disabled = !(state.inPoint !== null && state.outPoint !== null);
  }
  
  // Update timeline markers
  renderIOPointsOnTimeline();
}

function renderIOPointsOnTimeline() {
  const timeline = document.getElementById('timeline');
  if (!timeline || !videoElement) return;
  
  // Remove existing markers
  timeline.querySelectorAll('.timeline-io-range, .timeline-in-point, .timeline-out-point').forEach(el => el.remove());
  
  const duration = videoElement.duration;
  if (!duration) return;
  
  // Add in point marker
  if (state.inPoint !== null) {
    const inMarker = document.createElement('div');
    inMarker.className = 'timeline-in-point';
    inMarker.style.left = `${(state.inPoint / duration) * 100}%`;
    timeline.appendChild(inMarker);
  }
  
  // Add out point marker
  if (state.outPoint !== null) {
    const outMarker = document.createElement('div');
    outMarker.className = 'timeline-out-point';
    outMarker.style.left = `${(state.outPoint / duration) * 100}%`;
    timeline.appendChild(outMarker);
  }
  
  // Add range highlight
  if (state.inPoint !== null && state.outPoint !== null) {
    const range = document.createElement('div');
    range.className = 'timeline-io-range';
    const startPercent = (state.inPoint / duration) * 100;
    const endPercent = (state.outPoint / duration) * 100;
    range.style.left = `${startPercent}%`;
    range.style.width = `${endPercent - startPercent}%`;
    timeline.appendChild(range);
  }
}

function addIOPointsToQueue() {
  if (state.inPoint === null || state.outPoint === null) {
    showToast('Set both in and out points first', 'error');
    return;
  }
  
  if (!state.selectedVideo) {
    showToast('Select a video first', 'error');
    return;
  }
  
  const duration = state.outPoint - state.inPoint;
  
  state.queue.push({
    id: state.nextQueueId++,
    videoFile: state.selectedVideo,
    start: state.inPoint,
    end: state.outPoint,
    text: `I/O Clip (${formatDuration(duration)})`,
    isIOClip: true
  });
  
  showToast(`Added clip: ${formatDuration(state.inPoint)} → ${formatDuration(state.outPoint)}`, 'success');
  
  // Clear I/O points for next clip
  state.inPoint = null;
  state.outPoint = null;
  updateIOPointsDisplay();
  
  renderQueue();
  saveProjectState();
}

// ===========================================
// TRANSCRIPT SEARCH
// ===========================================

function setupTranscriptSearch() {
  const searchInput = document.getElementById('transcriptSearch');
  const clearBtn = document.getElementById('clearSearch');
  const prevBtn = document.getElementById('searchPrev');
  const nextBtn = document.getElementById('searchNext');
  
  if (!searchInput) return;
  
  searchInput.addEventListener('input', (e) => {
    performSearch(e.target.value);
  });
  
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (e.shiftKey) {
        navigateSearch(-1);
      } else {
        navigateSearch(1);
      }
    } else if (e.key === 'Escape') {
      clearSearch();
      searchInput.blur();
    }
  });
  
  clearBtn?.addEventListener('click', clearSearch);
  prevBtn?.addEventListener('click', () => navigateSearch(-1));
  nextBtn?.addEventListener('click', () => navigateSearch(1));
}

function performSearch(query) {
  state.searchQuery = query.toLowerCase().trim();
  state.searchMatches = [];
  state.currentSearchIndex = -1;
  
  const clearBtn = document.getElementById('clearSearch');
  const searchNav = document.getElementById('searchNav');
  const resultsCount = document.getElementById('searchResultsCount');
  
  if (!state.searchQuery) {
    clearBtn.style.display = 'none';
    searchNav.style.display = 'none';
    resultsCount.textContent = '';
    renderSegments();
    return;
  }
  
  clearBtn.style.display = 'flex';
  
  // Find matches
  state.transcript.segments.forEach((seg, index) => {
    if (seg.text && seg.text.toLowerCase().includes(state.searchQuery)) {
      state.searchMatches.push(index);
    }
  });
  
  // Update UI
  if (state.searchMatches.length > 0) {
    searchNav.style.display = 'flex';
    state.currentSearchIndex = 0;
    resultsCount.textContent = `${state.searchMatches.length} found`;
  } else {
    searchNav.style.display = 'none';
    resultsCount.textContent = 'No matches';
  }
  
  renderSegments();
  
  // Scroll to first match
  if (state.searchMatches.length > 0) {
    scrollToSearchMatch(0);
  }
}

function navigateSearch(direction) {
  if (state.searchMatches.length === 0) return;
  
  state.currentSearchIndex += direction;
  
  // Wrap around
  if (state.currentSearchIndex >= state.searchMatches.length) {
    state.currentSearchIndex = 0;
  } else if (state.currentSearchIndex < 0) {
    state.currentSearchIndex = state.searchMatches.length - 1;
  }
  
  scrollToSearchMatch(state.currentSearchIndex);
  renderSegments();
}

function scrollToSearchMatch(matchIndex) {
  const segmentIndex = state.searchMatches[matchIndex];
  const segmentEl = document.querySelector(`.segment-item[data-index="${segmentIndex}"]`);
  
  if (segmentEl) {
    segmentEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    
    // Also seek video to this segment
    const seg = state.transcript.segments[segmentIndex];
    if (seg && videoElement) {
      videoElement.currentTime = seg.start;
    }
  }
  
  // Update results count
  const resultsCount = document.getElementById('searchResultsCount');
  if (resultsCount && state.searchMatches.length > 0) {
    resultsCount.textContent = `${matchIndex + 1}/${state.searchMatches.length}`;
  }
}

function clearSearch() {
  state.searchQuery = '';
  state.searchMatches = [];
  state.currentSearchIndex = -1;
  
  const searchInput = document.getElementById('transcriptSearch');
  const clearBtn = document.getElementById('clearSearch');
  const searchNav = document.getElementById('searchNav');
  const resultsCount = document.getElementById('searchResultsCount');
  
  if (searchInput) searchInput.value = '';
  if (clearBtn) clearBtn.style.display = 'none';
  if (searchNav) searchNav.style.display = 'none';
  if (resultsCount) resultsCount.textContent = '';
  
  renderSegments();
}

function highlightSearchText(text) {
  if (!state.searchQuery || !text) return escapeHtml(text);
  
  const escaped = escapeHtml(text);
  const regex = new RegExp(`(${escapeRegex(state.searchQuery)})`, 'gi');
  return escaped.replace(regex, '<mark>$1</mark>');
}

function escapeRegex(string) {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ===========================================
// PROJECT PERSISTENCE (LocalStorage)
// ===========================================

function saveProjectState() {
  const projectData = {
    queue: state.queue,
    nextQueueId: state.nextQueueId,
    selectedQueueItems: Array.from(state.selectedQueueItems),
    exportMode: state.exportMode,
    exportFormat: state.exportFormat,
    inPoint: state.inPoint,
    outPoint: state.outPoint,
    selectedVideo: state.selectedVideo,
    exportFilename: document.getElementById('exportFilename')?.value || 'merged-clip',
    timestamp: Date.now()
  };
  
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(projectData));
  } catch (e) {
    console.warn('Failed to save project state:', e);
  }
}

function loadProjectState() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return;
    
    const projectData = JSON.parse(saved);
    
    // Restore queue
    if (projectData.queue && Array.isArray(projectData.queue)) {
      state.queue = projectData.queue;
      state.nextQueueId = projectData.nextQueueId || state.queue.length + 1;
    }
    
    // Restore selections
    if (projectData.selectedQueueItems) {
      state.selectedQueueItems = new Set(projectData.selectedQueueItems);
    }
    
    // Restore export options
    if (projectData.exportMode) {
      state.exportMode = projectData.exportMode;
      document.querySelectorAll('[data-mode]').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.mode === state.exportMode);
      });
    }
    
    if (projectData.exportFormat) {
      state.exportFormat = projectData.exportFormat;
      document.querySelectorAll('[data-format]').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.format === state.exportFormat);
      });
    }
    
    if (projectData.exportFilename) {
      const filenameInput = document.getElementById('exportFilename');
      if (filenameInput) filenameInput.value = projectData.exportFilename;
    }
    
    // Restore I/O points (only if same video)
    if (projectData.selectedVideo) {
      state.inPoint = projectData.inPoint;
      state.outPoint = projectData.outPoint;
    }
    
    renderQueue();
    
    // Show notification if restoring
    if (state.queue.length > 0) {
      showToast(`Restored ${state.queue.length} clip(s) from last session`, 'info');
    }
    
  } catch (e) {
    console.warn('Failed to load project state:', e);
  }
}

function clearProjectState() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch (e) {
    console.warn('Failed to clear project state:', e);
  }
}
// =============================================
// CENSORSHIP FEATURE (UPGRADED)
// =============================================

// =============================================
// SIDEBAR FEATURES
// =============================================

function setupSidebarFeatures() {
  // Sort dropdown
  document.querySelectorAll('.sort-option').forEach(btn => {
    btn.addEventListener('click', () => {
      const sortBy = btn.dataset.sort;
      if (state.videoSortBy === sortBy) {
        state.videoSortAsc = !state.videoSortAsc;
      } else {
        state.videoSortBy = sortBy;
        state.videoSortAsc = true;
      }
      
      // Update active state
      document.querySelectorAll('.sort-option').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      
      renderVideoList(document.getElementById('videoSearch')?.value || '');
      saveSidebarState();
    });
  });
  
  // Load saved sidebar state
  loadSidebarState();
}

function saveSidebarState() {
  try {
    localStorage.setItem('videoClipper_sidebar', JSON.stringify({
      sortBy: state.videoSortBy,
      sortAsc: state.videoSortAsc
    }));
  } catch (e) {
    console.warn('Failed to save sidebar state:', e);
  }
}

function loadSidebarState() {
  try {
    const saved = localStorage.getItem('videoClipper_sidebar');
    if (saved) {
      const data = JSON.parse(saved);
      state.videoSortBy = data.sortBy || 'name';
      state.videoSortAsc = data.sortAsc !== false;
      
      // Apply sort state
      document.querySelectorAll('.sort-option').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.sort === state.videoSortBy);
      });
    }
  } catch (e) {
    console.warn('Failed to load sidebar state:', e);
  }
}

// =============================================
// CENSORSHIP FEATURE (UPGRADED)
// =============================================

// Profanity presets
const PROFANITY_PRESETS = {
  mild: ['damn', 'hell', 'crap', 'ass', 'piss', 'suck', 'jerk'],
  moderate: ['damn', 'hell', 'crap', 'ass', 'piss', 'suck', 'jerk', 'shit', 'bitch', 'bastard', 'dick', 'prick'],
  strong: ['damn', 'hell', 'crap', 'ass', 'piss', 'suck', 'jerk', 'shit', 'bitch', 'bastard', 'dick', 'prick', 'fuck', 'cock', 'cunt', 'asshole', 'motherfucker', 'bullshit', 'goddamn']
};

function setupCensorshipFeature() {
  // Censor toggle button (new design)
  const censorToggleBtn = document.getElementById('censorToggleBtn');
  const censorCheckbox = document.getElementById('censorToggle');
  
  censorToggleBtn?.addEventListener('click', () => {
    state.censorEnabled = !state.censorEnabled;
    if (censorCheckbox) censorCheckbox.checked = state.censorEnabled;
    updateCensorToggleUI();
    renderSegments();
  });
  
  // Legacy checkbox listener
  censorCheckbox?.addEventListener('change', (e) => {
    state.censorEnabled = e.target.checked;
    updateCensorToggleUI();
    renderSegments();
  });
  
  // Add censor word
  document.getElementById('addCensorWordBtn')?.addEventListener('click', addCensorWord);
  document.getElementById('censorWordInput')?.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') addCensorWord();
  });
  
  // Open censor modal
  document.getElementById('manageCensorBtn')?.addEventListener('click', openCensorModal);
  document.getElementById('closeCensorModal')?.addEventListener('click', closeCensorModal);
  
  // Censor mode toggle (mute vs bleep)
  document.getElementById('censorMode')?.addEventListener('change', (e) => {
    state.censorMode = e.target.value;
    saveCensorSettings();
    updateCensorModeDescription();
  });
  
  // Match mode
  document.getElementById('censorMatchMode')?.addEventListener('change', (e) => {
    state.censorMatchMode = e.target.value;
    saveCensorSettings();
    if (state.censorEnabled) renderSegments();
  });
  
  // Category input
  document.getElementById('censorCategory')?.addEventListener('change', () => {
    // Just for UI, category is read when adding word
  });
  
  // Preset buttons
  document.getElementById('loadMildPreset')?.addEventListener('click', () => loadPreset('mild'));
  document.getElementById('loadModeratePreset')?.addEventListener('click', () => loadPreset('moderate'));
  document.getElementById('loadStrongPreset')?.addEventListener('click', () => loadPreset('strong'));
  document.getElementById('clearAllWords')?.addEventListener('click', clearAllCensorWords);
  
  // Import/Export
  document.getElementById('exportCensorList')?.addEventListener('click', exportCensorList);
  document.getElementById('importCensorList')?.addEventListener('click', () => {
    document.getElementById('importCensorFile')?.click();
  });
  document.getElementById('importCensorFile')?.addEventListener('change', importCensorList);
}

function loadCensorWords() {
  try {
    const saved = localStorage.getItem(CENSOR_WORDS_KEY);
    if (saved) {
      const data = JSON.parse(saved);
      // Handle both old format (array of strings) and new format (array of objects)
      if (Array.isArray(data)) {
        if (data.length > 0 && typeof data[0] === 'string') {
          // Migrate old format
          state.censorWords = data.map(word => ({
            word: word,
            enabled: true,
            category: 'custom'
          }));
        } else {
          state.censorWords = data;
        }
      }
      renderCensorWordsList();
      updateCensorBadge();
    }
    
    // Load settings
    const settings = localStorage.getItem(CENSOR_WORDS_KEY + '_settings');
    if (settings) {
      const s = JSON.parse(settings);
      state.censorMode = s.censorMode || 'bleep';
      state.censorMatchMode = s.censorMatchMode || 'contains';
      
      // Update UI
      const modeSelect = document.getElementById('censorMode');
      if (modeSelect) modeSelect.value = state.censorMode;
      const matchSelect = document.getElementById('censorMatchMode');
      if (matchSelect) matchSelect.value = state.censorMatchMode;
    }
    
    // Update toggle button UI
    updateCensorToggleUI();
  } catch (e) {
    console.warn('Failed to load censor words:', e);
  }
}

function saveCensorWords() {
  try {
    localStorage.setItem(CENSOR_WORDS_KEY, JSON.stringify(state.censorWords));
    updateCensorBadge();
  } catch (e) {
    console.warn('Failed to save censor words:', e);
  }
}

function saveCensorSettings() {
  try {
    localStorage.setItem(CENSOR_WORDS_KEY + '_settings', JSON.stringify({
      censorMode: state.censorMode,
      censorMatchMode: state.censorMatchMode
    }));
  } catch (e) {
    console.warn('Failed to save censor settings:', e);
  }
}

function addCensorWord() {
  const input = document.getElementById('censorWordInput');
  const categorySelect = document.getElementById('censorCategory');
  const word = input?.value.trim().toLowerCase();
  const category = categorySelect?.value || 'custom';
  
  if (!word) return;
  
  // Check for duplicates
  if (state.censorWords.some(cw => cw.word === word)) {
    showToast('Word already in list', 'warning');
    return;
  }
  
  // Validate regex if in regex mode
  if (state.censorMatchMode === 'regex') {
    try {
      new RegExp(word, 'i');
    } catch (e) {
      showToast('Invalid regex pattern', 'error');
      return;
    }
  }
  
  state.censorWords.push({
    word: word,
    enabled: true,
    category: category
  });
  
  saveCensorWords();
  renderCensorWordsList();
  input.value = '';
  
  // Re-render segments to show censored words
  if (state.censorEnabled) {
    renderSegments();
  }
  
  showToast(`Added "${word}" to censor list`, 'success');
}

function removeCensorWord(word) {
  state.censorWords = state.censorWords.filter(cw => cw.word !== word);
  saveCensorWords();
  renderCensorWordsList();
  
  if (state.censorEnabled) {
    renderSegments();
  }
}

function toggleCensorWord(word) {
  const censorWord = state.censorWords.find(cw => cw.word === word);
  if (censorWord) {
    censorWord.enabled = !censorWord.enabled;
    saveCensorWords();
    renderCensorWordsList();
    
    if (state.censorEnabled) {
      renderSegments();
    }
  }
}

function loadPreset(presetName) {
  const preset = PROFANITY_PRESETS[presetName];
  if (!preset) return;
  
  let addedCount = 0;
  for (const word of preset) {
    if (!state.censorWords.some(cw => cw.word === word)) {
      state.censorWords.push({
        word: word,
        enabled: true,
        category: 'profanity'
      });
      addedCount++;
    }
  }
  
  saveCensorWords();
  renderCensorWordsList();
  
  if (state.censorEnabled) {
    renderSegments();
  }
  
  showToast(`Loaded ${presetName} preset: ${addedCount} words added`, 'success');
}

function clearAllCensorWords() {
  if (state.censorWords.length === 0) return;
  
  if (confirm('Are you sure you want to clear all censor words?')) {
    state.censorWords = [];
    saveCensorWords();
    renderCensorWordsList();
    
    if (state.censorEnabled) {
      renderSegments();
    }
    
    showToast('Censor list cleared', 'info');
  }
}

function exportCensorList() {
  if (state.censorWords.length === 0) {
    showToast('No words to export', 'warning');
    return;
  }
  
  const data = {
    version: 1,
    words: state.censorWords,
    settings: {
      censorMode: state.censorMode,
      censorMatchMode: state.censorMatchMode
    }
  };
  
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'censor-words.json';
  a.click();
  URL.revokeObjectURL(url);
  
  showToast('Censor list exported', 'success');
}

function importCensorList(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const data = JSON.parse(e.target.result);
      
      let imported = [];
      if (data.version === 1 && Array.isArray(data.words)) {
        imported = data.words;
        // Also import settings if available
        if (data.settings) {
          state.censorMode = data.settings.censorMode || 'bleep';
          state.censorMatchMode = data.settings.censorMatchMode || 'contains';
          saveCensorSettings();
          
          const modeSelect = document.getElementById('censorMode');
          if (modeSelect) modeSelect.value = state.censorMode;
          const matchSelect = document.getElementById('censorMatchMode');
          if (matchSelect) matchSelect.value = state.censorMatchMode;
        }
      } else if (Array.isArray(data)) {
        // Simple array format
        imported = data.map(item => {
          if (typeof item === 'string') {
            return { word: item, enabled: true, category: 'custom' };
          }
          return item;
        });
      }
      
      // Merge with existing, avoiding duplicates
      let addedCount = 0;
      for (const item of imported) {
        if (!state.censorWords.some(cw => cw.word === item.word)) {
          state.censorWords.push(item);
          addedCount++;
        }
      }
      
      saveCensorWords();
      renderCensorWordsList();
      
      if (state.censorEnabled) {
        renderSegments();
      }
      
      showToast(`Imported ${addedCount} words`, 'success');
    } catch (err) {
      showToast('Failed to import: invalid file format', 'error');
    }
  };
  reader.readAsText(file);
  
  // Reset input
  event.target.value = '';
}

function renderCensorWordsList() {
  const container = document.getElementById('censorWordsList');
  if (!container) return;
  
  if (state.censorWords.length === 0) {
    container.innerHTML = '<div class="empty-censor-list">No words added yet</div>';
    return;
  }
  
  // Group by category
  const categories = {};
  for (const cw of state.censorWords) {
    const cat = cw.category || 'custom';
    if (!categories[cat]) categories[cat] = [];
    categories[cat].push(cw);
  }
  
  let html = '';
  for (const [category, words] of Object.entries(categories)) {
    html += `<div class="censor-category">
      <div class="censor-category-label">${escapeHtml(category)}</div>
      <div class="censor-category-words">
        ${words.map(cw => `
          <div class="censor-word-tag ${cw.enabled ? '' : 'disabled'}">
            <button class="censor-word-toggle" onclick="toggleCensorWord('${escapeHtml(cw.word)}')" title="${cw.enabled ? 'Disable' : 'Enable'}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="12" height="12">
                ${cw.enabled 
                  ? '<polyline points="20 6 9 17 4 12"/>' 
                  : '<circle cx="12" cy="12" r="10"/>'}
              </svg>
            </button>
            <span class="censor-word-text">${escapeHtml(cw.word)}</span>
            <button class="censor-word-remove" onclick="removeCensorWord('${escapeHtml(cw.word)}')" title="Remove">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="12" height="12">
                <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
              </svg>
            </button>
          </div>
        `).join('')}
      </div>
    </div>`;
  }
  
  container.innerHTML = html;
}

function updateCensorBadge() {
  const badge = document.getElementById('censorBadge');
  if (badge) {
    const enabledCount = state.censorWords.filter(cw => cw.enabled).length;
    badge.textContent = enabledCount;
    // Always show badge now (new design)
  }
}

function updateCensorToggleUI() {
  const toggleBtn = document.getElementById('censorToggleBtn');
  const checkbox = document.getElementById('censorToggle');
  const indicator = document.getElementById('censorIndicator');
  
  if (toggleBtn) {
    toggleBtn.classList.toggle('active', state.censorEnabled);
  }
  if (checkbox) {
    checkbox.checked = state.censorEnabled;
  }
  if (indicator) {
    indicator.textContent = state.censorEnabled ? 'On' : 'Off';
  }
}

function updateCensorModeDescription() {
  const desc = document.getElementById('censorModeDesc');
  if (desc) {
    desc.textContent = state.censorMode === 'bleep' ? 'bleeped' : 'silenced';
  }
}

function openCensorModal() {
  document.getElementById('censorModal')?.classList.add('active');
  renderCensorWordsList();
  updateCensorModeDescription();
}

function closeCensorModal() {
  document.getElementById('censorModal')?.classList.remove('active');
}

// Check if a word should be censored
function isCensoredWord(word) {
  if (!state.censorEnabled || !word) return false;
  const cleanWord = word.toLowerCase().replace(/[^a-z0-9]/g, '');
  
  return state.censorWords.some(cw => {
    if (!cw.enabled) return false;
    
    switch (state.censorMatchMode) {
      case 'exact':
        return cleanWord === cw.word;
      case 'regex':
        try {
          return new RegExp(cw.word, 'i').test(cleanWord);
        } catch {
          return false;
        }
      case 'contains':
      default:
        return cleanWord === cw.word || cleanWord.includes(cw.word);
    }
  });
}

// Get censor timing data for export
function getCensorTimings() {
  if (!state.censorEnabled || state.censorWords.length === 0) return [];
  
  const timings = [];
  
  for (const segment of state.transcript.segments) {
    if (!segment.words) continue;
    
    for (const wordData of segment.words) {
      if (isCensoredWord(wordData.word)) {
        timings.push({
          start: wordData.start,
          end: wordData.end,
          word: wordData.word
        });
      }
    }
  }
  
  return timings;
}

// =============================================
// KARAOKE WORD HIGHLIGHTING
// =============================================

function highlightCurrentWord() {
  if (!videoElement || !state.karaokeEnabled) return;
  
  const currentTime = videoElement.currentTime;
  
  // Remove previous highlights
  document.querySelectorAll('.word-highlight.active').forEach(el => {
    el.classList.remove('active');
  });
  
  // Find and highlight current word
  const wordElements = document.querySelectorAll('.word-highlight');
  for (const el of wordElements) {
    const start = parseFloat(el.dataset.start);
    const end = parseFloat(el.dataset.end);
    
    if (currentTime >= start && currentTime <= end) {
      el.classList.add('active');
      
      // Scroll word into view if needed
      const container = document.getElementById('segmentsList');
      const rect = el.getBoundingClientRect();
      const containerRect = container.getBoundingClientRect();
      
      if (rect.top < containerRect.top || rect.bottom > containerRect.bottom) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      break;
    }
  }
}

// Render segment text with word-level spans for karaoke
function renderSegmentTextWithWords(segment, segmentIndex) {
  if (!segment.words || segment.words.length === 0) {
    // Fallback to plain text if no word data
    return state.searchQuery 
      ? highlightSearchText(segment.text) 
      : escapeHtml(segment.text);
  }
  
  return segment.words.map((wordData, wordIndex) => {
    const word = wordData.word;
    const isCensored = isCensoredWord(word);
    const displayWord = isCensored ? '●●●●' : escapeHtml(word);
    const classes = ['word-highlight'];
    
    if (isCensored) classes.push('censored');
    
    // Check if this word matches search
    if (state.searchQuery && word.toLowerCase().includes(state.searchQuery.toLowerCase())) {
      classes.push('search-match-word');
    }
    
    return `<span class="${classes.join(' ')}" 
                  data-start="${wordData.start}" 
                  data-end="${wordData.end}"
                  data-segment="${segmentIndex}"
                  data-word="${wordIndex}"
                  onclick="seekToWord(${wordData.start})"
                  title="${formatDuration(wordData.start)}">${displayWord}</span>`;
  }).join(' ');
}

function seekToWord(time) {
  if (!videoElement) return;
  videoElement.currentTime = time;
}

// Toggle karaoke mode
function toggleKaraokeMode() {
  state.karaokeEnabled = !state.karaokeEnabled;
  const btn = document.getElementById('karaokeToggleBtn');
  if (btn) {
    btn.classList.toggle('active', state.karaokeEnabled);
  }
  showToast(`Karaoke mode ${state.karaokeEnabled ? 'enabled' : 'disabled'}`, 'info');
}

// Make functions globally available
window.removeCensorWord = removeCensorWord;
window.toggleCensorWord = toggleCensorWord;
window.seekToWord = seekToWord;
window.toggleKaraokeMode = toggleKaraokeMode;
window.selectVideo = selectVideo;
window.seekToTime = seekToTime;
window.handleSegmentClick = handleSegmentClick;
window.seekToSegment = seekToSegment;
window.toggleQueueItemSelection = toggleQueueItemSelection;
window.removeFromQueue = removeFromQueue;
window.handleQueueDragStart = handleQueueDragStart;
window.handleQueueDragOver = handleQueueDragOver;
window.handleQueueDragLeave = handleQueueDragLeave;
window.handleQueueDrop = handleQueueDrop;
window.moveQueueItem = moveQueueItem;
window.showVideoInfo = showVideoInfo;
window.deleteVideo = deleteVideo;
window.filterByTopic = filterByTopic;
window.addKeyMomentToQueue = addKeyMomentToQueue;
window.addAllKeyMomentsToQueue = addAllKeyMomentsToQueue;
window.previewClip = previewClip;
window.addClipToQueue = addClipToQueue;