'use strict';

/* ==========================================================================
   UTILS
   ========================================================================== */
const Utils = {
  uuid(){
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
      const r = Math.random()*16|0, v = c==='x'?r:(r&0x3|0x8);
      return v.toString(16);
    });
  },
  formatTime(sec){
    if (!isFinite(sec) || sec < 0) sec = 0;
    const m = Math.floor(sec/60), s = Math.floor(sec%60);
    return `${m}:${s.toString().padStart(2,'0')}`;
  },
  formatDuration(sec){
    if (!isFinite(sec) || sec < 0) sec = 0;
    const h = Math.floor(sec/3600), m = Math.floor((sec%3600)/60);
    if (h > 0) return `${h} h ${m} min`;
    return `${m} min`;
  },
  formatBytes(bytes){
    if (bytes == null) return '—';
    if (bytes < 1024) return bytes + ' o';
    const units = ['Ko','Mo','Go','To'];
    let i = -1;
    do { bytes /= 1024; i++; } while (bytes >= 1024 && i < units.length-1);
    return bytes.toFixed(1) + ' ' + units[i];
  },
  debounce(fn, ms){
    let t; return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  },
  escapeHtml(str){
    return (str||'').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  },
  displayName(track){
    return track.alias || track.title || 'Titre inconnu';
  },
  extractDominantColor(imgEl){
    try{
      const c = document.createElement('canvas');
      c.width = 24; c.height = 24;
      const ctx = c.getContext('2d');
      ctx.drawImage(imgEl, 0, 0, 24, 24);
      const data = ctx.getImageData(0,0,24,24).data;
      let r=0,g=0,b=0,n=0;
      for (let i=0;i<data.length;i+=4){ r+=data[i]; g+=data[i+1]; b+=data[i+2]; n++; }
      return `${Math.round(r/n)},${Math.round(g/n)},${Math.round(b/n)}`;
    }catch(e){ return null; }
  }
};

/* ==========================================================================
   INDEXEDDB — handles de fichiers + cache de pochettes
   ========================================================================== */
const DB = {
  _db: null,
  async open(){
    if (this._db) return this._db;
    this._db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('lecteur_musical_db', 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('handles')) db.createObjectStore('handles');
        if (!db.objectStoreNames.contains('covers')) db.createObjectStore('covers');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return this._db;
  },
  async put(store, key, value){
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  },
  async get(store, key){
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readonly');
      const req = tx.objectStore(store).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  },
  async del(store, key){
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  },
  async clear(store){
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
};

/* ==========================================================================
   STORAGE (LocalStorage) — préférences & métadonnées texte
   ========================================================================== */
const SCHEMA_VERSION = 1;
const DEFAULT_SETTINGS = {
  theme: 'dark',
  accentColor: '#E8A855',
  textSize: 1,
  animationsEnabled: true,
  defaultVolume: 0.8,
  lastVolume: 0.8,
  crossfadeSeconds: 5,
  normalizeVolume: false,
  autoResume: true,
  autoplayNext: true,
  backgroundBehavior: 'continue',
  notificationsEnabled: true,
  watchedFolderIds: [],
  lastPlayedTrackId: null,
  lastPositionSeconds: 0,
  lastPlaylistId: null,
  lastFilters: { query: '', field: 'all', sort: 'dateAdded', dir: 'desc' },
  language: 'fr',
  eqBands: [0,0,0,0,0,0],
  eqPreset: 'flat',
  visualizerEnabled: true,
  fxSpeed: 1,
  fxEcho: 0,
  fxReverb: 0,
  syncAcrossTabs: false
};

const Storage = {
  _key(k){ return 'lm_' + k; },
  load(key, fallback){
    try{
      const raw = localStorage.getItem(this._key(key));
      if (raw == null) return fallback;
      return JSON.parse(raw);
    }catch(e){ return fallback; }
  },
  save(key, value){
    try{ localStorage.setItem(this._key(key), JSON.stringify(value)); }
    catch(e){ ErrorManager.report('storage', e); }
  },
  init(){
    const version = this.load('schema_version', 0);
    if (version < SCHEMA_VERSION){
      this.save('schema_version', SCHEMA_VERSION);
    }
  }
};

/* ==========================================================================
   ERROR MANAGER
   ========================================================================== */
const ErrorManager = {
  report(type, context){
    console.warn('[Erreur]', type, context);
  },
  notify(message, severity){
    Toast.show(message, severity);
  }
};

/* ==========================================================================
   TOAST
   ========================================================================== */
const Toast = {
  show(message, severity){
    const host = document.getElementById('toastHost');
    const el = document.createElement('div');
    el.className = 'toast';
    if (severity === 'error') el.style.color = 'var(--danger)';
    el.textContent = message;
    host.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity 200ms'; setTimeout(()=>el.remove(), 220); }, 2600);
  }
};

/* ==========================================================================
   ETAT APPLICATIF
   ========================================================================== */
const AppState = {
  settings: { ...DEFAULT_SETTINGS },
  library: [],        // Track[]
  playlists: [],       // Playlist[]
  virtualFolders: [],  // VirtualFolder[]
  queue: { trackIds: [], currentIndex: -1, shuffle: false, shuffleHistory: [], repeatMode: 'off', originContext: null },
  currentView: 'home',
  activeSegment: 'categories',
  homeFilterQuery: '',
  homeFilterField: 'all',
  activeCategoryOrList: null, // { type:'category'|'playlist'|'folder', id }
  trackListSort: { key: 'dateAdded', dir: 'desc' }
};

function loadPersistedState(){
  AppState.settings = { ...DEFAULT_SETTINGS, ...Storage.load('settings', {}) };
  AppState.library = Storage.load('library_index', []);
  AppState.playlists = Storage.load('playlists', []);
  AppState.virtualFolders = Storage.load('virtual_folders', []);
  const savedQueue = Storage.load('queue_snapshot', null);
  if (savedQueue) AppState.queue = savedQueue;
}
function persistSettings(){ Storage.save('settings', AppState.settings); }
function persistLibrary(){ Storage.save('library_index', AppState.library); }
function persistPlaylists(){ Storage.save('playlists', AppState.playlists); }
function persistFolders(){ Storage.save('virtual_folders', AppState.virtualFolders); }
function persistQueue(){ Storage.save('queue_snapshot', AppState.queue); }

/* ==========================================================================
   FILE SYSTEM MANAGER — sélection & scan des dossiers
   ========================================================================== */
const AUDIO_EXT = ['mp3','wav','flac','m4a','aac','ogg','oga','opus','weba'];

const FileSystemManager = {
  supportsFSA(){ return 'showDirectoryPicker' in window; },

  async pickDirectory(){
    if (!this.supportsFSA()){
      document.getElementById('folderFallbackInput').click();
      return;
    }
    try{
      const handle = await window.showDirectoryPicker();
      const perm = await handle.requestPermission({ mode: 'read' });
      if (perm !== 'granted'){ Toast.show("Autorisation refusée."); return; }
      const folderId = Utils.uuid();
      await DB.put('handles', folderId, handle);
      await this.scanDirectoryHandle(handle, folderId);
      AppState.settings.watchedFolderIds.push(folderId);
      persistSettings();
      renderSettingsValues();
    }catch(e){
      if (e.name !== 'AbortError') ErrorManager.report('directory-pick', e);
    }
  },

  async scanDirectoryHandle(dirHandle, folderId){
    UI.showScanBanner(true);
    let count = 0;
    const found = [];
    async function walk(handle){
      for await (const [name, entry] of handle.entries()){
        if (entry.kind === 'file'){
          const ext = name.split('.').pop().toLowerCase();
          if (AUDIO_EXT.includes(ext)){
            found.push({ name, entry });
            count++;
            UI.updateScanCount(count);
          }
        } else if (entry.kind === 'directory'){
          await walk(entry);
        }
      }
    }
    try{ await walk(dirHandle); }
    catch(e){ ErrorManager.report('scan', e); }

    for (const { name, entry } of found){
      const handleRef = Utils.uuid();
      await DB.put('handles', handleRef, entry);
      const track = await MetadataExtractor.buildTrackFromFileEntry(entry, name, handleRef, folderId);
      Library.addTrack(track);
    }
    UI.showScanBanner(false);
    Toast.show(`${count} titre${count>1?'s':''} ajouté${count>1?'s':''}.`);
    UI.renderAll();
  },

  async handleFallbackFiles(fileList){
    UI.showScanBanner(true);
    const files = Array.from(fileList).filter(f => AUDIO_EXT.includes(f.name.split('.').pop().toLowerCase()));
    let count = 0;
    for (const file of files){
      count++;
      UI.updateScanCount(count);
      const track = await MetadataExtractor.buildTrackFromFile(file);
      Library.addTrack(track);
    }
    UI.showScanBanner(false);
    Toast.show(`${count} titre${count>1?'s':''} ajouté${count>1?'s':''}. (Rescan requis à la prochaine session)`);
    UI.renderAll();
  },

  async getPlayableFile(track){
    if (track.source === 'url') return null;
    try{
      const handle = await DB.get('handles', track.handleRef);
      if (!handle) throw new Error('handle-missing');
      if (handle.queryPermission){
        const perm = await handle.queryPermission({ mode: 'read' });
        if (perm !== 'granted'){
          const req = await handle.requestPermission({ mode: 'read' });
          if (req !== 'granted') throw new Error('permission-denied');
        }
      }
      const file = await handle.getFile();
      return file;
    }catch(e){
      Library.markMissing(track.id, true);
      throw e;
    }
  }
};

/* ==========================================================================
   METADATA EXTRACTOR
   ========================================================================== */
const MetadataExtractor = {
  async readDuration(file){
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const a = new Audio();
      a.preload = 'metadata';
      a.src = url;
      const done = (val) => { URL.revokeObjectURL(url); resolve(val); };
      a.addEventListener('loadedmetadata', () => done(a.duration || 0));
      a.addEventListener('error', () => done(0));
      setTimeout(() => done(0), 4000);
    });
  },
  parseNameGuess(filename){
    const base = filename.replace(/\.[^/.]+$/, '');
    const parts = base.split(' - ');
    if (parts.length >= 2) return { artist: parts[0].trim(), title: parts.slice(1).join(' - ').trim() };
    return { artist: 'Artiste inconnu', title: base };
  },
  async buildTrackFromFile(file){
    const guess = this.parseNameGuess(file.name);
    const duration = await this.readDuration(file);
    return {
      id: Utils.uuid(), source: 'local', handleRef: null, remoteUrl: null,
      title: guess.title, alias: null, artist: guess.artist, album: '',
      duration, format: file.name.split('.').pop().toLowerCase(),
      size: file.size, coverBlobId: null, dateAdded: new Date().toISOString(),
      lastPlayed: null, playCount: 0, favorite: false, missing: false,
      tags: [], lyrics: '',
      _tempFile: file
    };
  },
  async buildTrackFromFileEntry(entry, name, handleRef, folderId){
    const file = await entry.getFile();
    const guess = this.parseNameGuess(name);
    const duration = await this.readDuration(file);
    return {
      id: Utils.uuid(), source: 'local', handleRef, remoteUrl: null, folderId,
      title: guess.title, alias: null, artist: guess.artist, album: '',
      duration, format: name.split('.').pop().toLowerCase(),
      size: file.size, coverBlobId: null, dateAdded: new Date().toISOString(),
      lastPlayed: null, playCount: 0, favorite: false, missing: false,
      tags: [], lyrics: ''
    };
  }
};

/* ==========================================================================
   REMOTE AUDIO
   ========================================================================== */
const RemoteAudio = {
  addFromUrl(url, title){
    if (!/^https?:\/\//i.test(url)){ Toast.show('Lien invalide.', 'error'); return; }
    const track = {
      id: Utils.uuid(), source: 'url', handleRef: null, remoteUrl: url,
      title: title || url.split('/').pop() || 'Lien audio', alias: null,
      artist: 'Lien externe', album: '', duration: 0, format: 'url', size: null,
      coverBlobId: null, dateAdded: new Date().toISOString(), lastPlayed: null,
      playCount: 0, favorite: false, missing: false, tags: [], lyrics: ''
    };
    Library.addTrack(track);
    Toast.show('Lien ajouté à la bibliothèque.');
    UI.renderAll();
  }
};

/* ==========================================================================
   LIBRARY MANAGER
   ========================================================================== */
const Library = {
  addTrack(track){
    AppState.library.push(track);
    persistLibrary();
  },
  removeTrack(id){
    AppState.library = AppState.library.filter(t => t.id !== id);
    AppState.playlists.forEach(p => p.trackIds = p.trackIds.filter(tid => tid !== id));
    AppState.virtualFolders.forEach(f => f.childTrackIds = f.childTrackIds.filter(tid => tid !== id));
    persistLibrary(); persistPlaylists(); persistFolders();
  },
  renameTrack(id, alias){
    const t = this.getById(id);
    if (t){ t.alias = alias; persistLibrary(); }
  },
  toggleFavorite(id){
    const t = this.getById(id);
    if (t){ t.favorite = !t.favorite; persistLibrary(); }
    return t ? t.favorite : false;
  },
  markMissing(id, missing){
    const t = this.getById(id);
    if (t){ t.missing = missing; persistLibrary(); }
  },
  setTags(id, tags){
    const t = this.getById(id);
    if (t){ t.tags = tags; persistLibrary(); }
  },
  setLyrics(id, lyrics){
    const t = this.getById(id);
    if (t){ t.lyrics = lyrics; persistLibrary(); }
  },
  sortTracks(tracks, key, dir){
    const mul = dir === 'asc' ? 1 : -1;
    const arr = [...tracks];
    arr.sort((a,b) => {
      switch(key){
        case 'title': return Utils.displayName(a).localeCompare(Utils.displayName(b)) * mul;
        case 'artist': return (a.artist||'').localeCompare(b.artist||'') * mul;
        case 'duration': return ((a.duration||0) - (b.duration||0)) * mul;
        case 'playCount': return ((a.playCount||0) - (b.playCount||0)) * mul;
        case 'dateAdded':
        default: return (new Date(a.dateAdded) - new Date(b.dateAdded)) * mul;
      }
    });
    return arr;
  },
  registerPlay(id){
    const t = this.getById(id);
    if (t){ t.playCount++; t.lastPlayed = new Date().toISOString(); persistLibrary(); }
  },
  getById(id){ return AppState.library.find(t => t.id === id); },
  all(){ return AppState.library; },
  favorites(){ return AppState.library.filter(t => t.favorite); },
  recent(){ return [...AppState.library].filter(t => t.lastPlayed).sort((a,b)=> new Date(b.lastPlayed)-new Date(a.lastPlayed)).slice(0,50); },
  newest(){ return [...AppState.library].sort((a,b)=> new Date(b.dateAdded)-new Date(a.dateAdded)).slice(0,50); },
  genres(){ return []; } // Non déterminable sans tags ID3 complets — section masquée si vide
};

/* ==========================================================================
   PLAYLIST MANAGER
   ========================================================================== */
const PlaylistManager = {
  create(name){
    const p = { id: Utils.uuid(), name: name || 'Nouvelle playlist', trackIds: [], dateCreated: new Date().toISOString(), dateModified: new Date().toISOString() };
    AppState.playlists.push(p); persistPlaylists();
    return p;
  },
  addTrack(playlistId, trackId){
    const p = AppState.playlists.find(x => x.id === playlistId);
    if (p && !p.trackIds.includes(trackId)){ p.trackIds.push(trackId); p.dateModified = new Date().toISOString(); persistPlaylists(); }
  },
  removeTrack(playlistId, trackId){
    const p = AppState.playlists.find(x => x.id === playlistId);
    if (p){ p.trackIds = p.trackIds.filter(id => id !== trackId); persistPlaylists(); }
  },
  reorderTrack(playlistId, from, to){
    const p = AppState.playlists.find(x => x.id === playlistId);
    if (!p) return;
    const [moved] = p.trackIds.splice(from, 1);
    p.trackIds.splice(to, 0, moved);
    p.dateModified = new Date().toISOString();
    persistPlaylists();
  },
  rename(playlistId, name){
    const p = AppState.playlists.find(x => x.id === playlistId);
    if (p){ p.name = name; persistPlaylists(); }
  },
  delete(playlistId){
    AppState.playlists = AppState.playlists.filter(p => p.id !== playlistId);
    persistPlaylists();
  },
  getById(id){ return AppState.playlists.find(p => p.id === id); }
};

/* ==========================================================================
   QUEUE MANAGER
   ========================================================================== */
const QueueManager = {
  setQueue(trackIds, originContext, startIndex){
    AppState.queue.trackIds = [...trackIds];
    AppState.queue.currentIndex = startIndex != null ? startIndex : 0;
    AppState.queue.shuffleHistory = [];
    AppState.queue.originContext = originContext;
    persistQueue();
  },
  currentTrackId(){
    return AppState.queue.trackIds[AppState.queue.currentIndex];
  },
  next(){
    const q = AppState.queue;
    if (!q.trackIds.length) return null;
    if (q.shuffle){
      const remaining = q.trackIds.map((_,i)=>i).filter(i => !q.shuffleHistory.includes(i) && i !== q.currentIndex);
      if (!remaining.length){
        if (q.repeatMode === 'all'){ q.shuffleHistory = []; }
        else return null;
      }
      const pool = q.trackIds.map((_,i)=>i).filter(i => !q.shuffleHistory.includes(i) && i !== q.currentIndex);
      const pick = pool.length ? pool[Math.floor(Math.random()*pool.length)] : q.currentIndex;
      q.shuffleHistory.push(q.currentIndex);
      q.currentIndex = pick;
    } else {
      if (q.repeatMode === 'one') { /* reste sur place */ }
      else if (q.currentIndex < q.trackIds.length - 1) q.currentIndex++;
      else if (q.repeatMode === 'all') q.currentIndex = 0;
      else return null;
    }
    persistQueue();
    return this.currentTrackId();
  },
  previous(){
    const q = AppState.queue;
    if (!q.trackIds.length) return null;
    if (q.shuffle && q.shuffleHistory.length){
      q.currentIndex = q.shuffleHistory.pop();
    } else if (q.currentIndex > 0){
      q.currentIndex--;
    } else if (q.repeatMode === 'all'){
      q.currentIndex = q.trackIds.length - 1;
    }
    persistQueue();
    return this.currentTrackId();
  },
  toggleShuffle(){ AppState.queue.shuffle = !AppState.queue.shuffle; persistQueue(); return AppState.queue.shuffle; },
  cycleRepeat(){
    const modes = ['off','all','one'];
    const idx = modes.indexOf(AppState.queue.repeatMode);
    AppState.queue.repeatMode = modes[(idx+1) % modes.length];
    persistQueue();
    return AppState.queue.repeatMode;
  },
  reorder(from, to){
    const arr = AppState.queue.trackIds;
    const currentId = arr[AppState.queue.currentIndex];
    const [moved] = arr.splice(from,1);
    arr.splice(to,0,moved);
    AppState.queue.currentIndex = arr.indexOf(currentId);
    persistQueue();
  },
  playNow(trackIds, originContext, index){
    this.setQueue(trackIds, originContext, index);
    Player.loadAndPlay(this.currentTrackId());
  }
};

/* ==========================================================================
   PLAYER ENGINE — Web Audio (égaliseur + visualiseur) + <audio>
   ========================================================================== */
const Player = {
  audioEl: null,
  audioCtx: null,
  sourceNode: null,
  filters: [],
  analyser: null,
  crossfadeTimer: null,
  _visualizerFrame: null,

  init(){
    this.audioEl = document.getElementById('audioEl');
    this.audioEl.addEventListener('timeupdate', () => UI.updateProgress());
    this.audioEl.addEventListener('ended', () => this.onEnded());
    this.audioEl.addEventListener('play', () => { UI.setPlayingState(true); TabSync.broadcastState(); });
    this.audioEl.addEventListener('pause', () => { UI.setPlayingState(false); TabSync.broadcastState(); });
    this.audioEl.addEventListener('error', () => {
      ErrorManager.notify("Impossible de lire ce morceau.", 'error');
    });
    this.audioEl.volume = AppState.settings.lastVolume ?? AppState.settings.defaultVolume;
    this.audioEl.playbackRate = AppState.settings.fxSpeed || 1;
    try{ this.audioEl.preservesPitch = true; }catch(e){}
  },

  ensureAudioGraph(){
    if (this.audioCtx) return;
    try{
      this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      this.sourceNode = this.audioCtx.createMediaElementSource(this.audioEl);
      const freqs = [60,250,1000,4000,8000,14000];
      this.filters = freqs.map((f, i) => {
        const filter = this.audioCtx.createBiquadFilter();
        filter.type = i === 0 ? 'lowshelf' : (i === freqs.length-1 ? 'highshelf' : 'peaking');
        filter.frequency.value = f;
        filter.gain.value = AppState.settings.eqBands[i] || 0;
        return filter;
      });
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 128;

      // Chaîne d'effets « DJ » — écho (delay + feedback) et réverbération (convolution),
      // mixés en parallèle avec le signal sec (dry), en sortie de l'égaliseur.
      this.dryGain = this.audioCtx.createGain();
      this.dryGain.gain.value = 1;

      this.delayNode = this.audioCtx.createDelay(2.0);
      this.delayNode.delayTime.value = 0.28;
      this.delayFeedback = this.audioCtx.createGain();
      this.delayFeedback.gain.value = (AppState.settings.fxEcho || 0) > 0 ? 0.32 : 0;
      this.delayWetGain = this.audioCtx.createGain();
      this.delayWetGain.gain.value = ((AppState.settings.fxEcho || 0) / 100) * 0.55;
      this.delayNode.connect(this.delayFeedback);
      this.delayFeedback.connect(this.delayNode);
      this.delayNode.connect(this.delayWetGain);

      this.convolver = this.audioCtx.createConvolver();
      this.convolver.buffer = this.buildImpulseResponse(2.4, 2.2);
      this.reverbGain = this.audioCtx.createGain();
      this.reverbGain.gain.value = ((AppState.settings.fxReverb || 0) / 100) * 0.85;
      this.convolver.connect(this.reverbGain);

      this.fxMix = this.audioCtx.createGain();
      this.dryGain.connect(this.fxMix);
      this.delayWetGain.connect(this.fxMix);
      this.reverbGain.connect(this.fxMix);

      let node = this.sourceNode;
      this.filters.forEach(f => { node.connect(f); node = f; });
      node.connect(this.dryGain);
      node.connect(this.delayNode);
      node.connect(this.convolver);

      this.fxMix.connect(this.analyser);
      this.analyser.connect(this.audioCtx.destination);
    }catch(e){ ErrorManager.report('audio-graph', e); }
  },

  buildImpulseResponse(duration, decay){
    const rate = this.audioCtx.sampleRate;
    const length = Math.max(1, Math.floor(rate * duration));
    const impulse = this.audioCtx.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch++){
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < length; i++){
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, decay);
      }
    }
    return impulse;
  },

  setSpeed(rate){
    this.audioEl.playbackRate = rate;
    try{ this.audioEl.preservesPitch = true; this.audioEl.mozPreservesPitch = true; this.audioEl.webkitPreservesPitch = true; }catch(e){}
    AppState.settings.fxSpeed = rate;
    persistSettings();
  },
  setEcho(percent){
    AppState.settings.fxEcho = percent;
    persistSettings();
    if (this.delayWetGain) this.delayWetGain.gain.value = (percent / 100) * 0.55;
    if (this.delayFeedback) this.delayFeedback.gain.value = percent > 0 ? 0.32 : 0;
  },
  setReverb(percent){
    AppState.settings.fxReverb = percent;
    persistSettings();
    if (this.reverbGain) this.reverbGain.gain.value = (percent / 100) * 0.85;
  },

  async loadAndPlay(trackId){
    const track = Library.getById(trackId);
    if (!track) return;
    try{
      if (track.source === 'url'){
        this.audioEl.src = track.remoteUrl;
      } else {
        const file = await FileSystemManager.getPlayableFile(track);
        this.audioEl.src = URL.createObjectURL(file);
      }
      this.ensureAudioGraph();
      if (this.audioCtx && this.audioCtx.state === 'suspended') this.audioCtx.resume();
      this.audioEl.playbackRate = AppState.settings.fxSpeed || 1;
      await this.audioEl.play();
      Library.registerPlay(trackId);
      Library.markMissing(trackId, false);
      AppState.settings.lastPlayedTrackId = trackId;
      persistSettings();
      MediaSessionManager.update(track);
      UI.updateNowPlaying(track);
      UI.renderMiniPlayer(track);
      TabSync.broadcastTrack(trackId);
    }catch(e){
      ErrorManager.notify(`« ${Utils.displayName(track)} » est introuvable.`, 'error');
      this.onEnded();
    }
  },

  play(){ this.audioEl.play().catch(()=>{}); },
  pause(){ this.audioEl.pause(); },
  togglePlay(){ this.audioEl.paused ? this.play() : this.pause(); },
  seek(seconds){ this.audioEl.currentTime = seconds; },
  setVolume(v){
    this.audioEl.volume = v;
    AppState.settings.lastVolume = v;
    persistSettings();
  },
  onEnded(){
    if (SleepTimer.isEndOfTrackPending()){
      SleepTimer.cancel();
      UI.setPlayingState(false);
      return;
    }
    const nextId = QueueManager.next();
    if (nextId && AppState.settings.autoplayNext) this.loadAndPlay(nextId);
    else UI.setPlayingState(false);
  },
  next(){ const id = QueueManager.next(); if (id) this.loadAndPlay(id); },
  previous(){
    if (this.audioEl.currentTime > 3){ this.seek(0); return; }
    const id = QueueManager.previous(); if (id) this.loadAndPlay(id);
  },
  applyEq(bandIndex, gain){
    AppState.settings.eqBands[bandIndex] = gain;
    if (this.filters[bandIndex]) this.filters[bandIndex].gain.value = gain;
    persistSettings();
  },
  getAnalyserData(){
    if (!this.analyser) return null;
    const data = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteFrequencyData(data);
    return data;
  }
};

/* ==========================================================================
   MEDIA SESSION
   ========================================================================== */
const MediaSessionManager = {
  init(){
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.setActionHandler('play', () => Player.play());
    navigator.mediaSession.setActionHandler('pause', () => Player.pause());
    navigator.mediaSession.setActionHandler('previoustrack', () => Player.previous());
    navigator.mediaSession.setActionHandler('nexttrack', () => Player.next());
    navigator.mediaSession.setActionHandler('seekto', (details) => { if (details.seekTime != null) Player.seek(details.seekTime); });
  },
  update(track){
    if (!('mediaSession' in navigator)) return;
    const artwork = track.coverBlobId ? [{ src: track.coverBlobId, sizes: '512x512', type: 'image/png' }] : [];
    navigator.mediaSession.metadata = new MediaMetadata({
      title: Utils.displayName(track),
      artist: track.artist || '',
      album: track.album || '',
      artwork
    });
  }
};

/* ==========================================================================
   MINUTEUR DE SOMMEIL
   ========================================================================== */
const SleepTimer = {
  _timeoutId: null, _endAt: null, _mode: null, // mode: 'duration' | 'endOfTrack'
  start(minutes){
    this.cancel();
    this._mode = 'duration';
    this._endAt = Date.now() + minutes * 60000;
    this._timeoutId = setTimeout(() => this.fire(), minutes * 60000);
    Toast.show(`Minuteur réglé : arrêt dans ${minutes} min.`);
  },
  startEndOfTrack(){
    this.cancel();
    this._mode = 'endOfTrack';
    Toast.show("La lecture s'arrêtera à la fin du titre en cours.");
  },
  cancel(){
    if (this._timeoutId) clearTimeout(this._timeoutId);
    this._timeoutId = null; this._endAt = null; this._mode = null;
  },
  fire(){
    Player.pause();
    Toast.show('Minuteur de sommeil : lecture arrêtée.');
    this.cancel();
  },
  isEndOfTrackPending(){ return this._mode === 'endOfTrack'; },
  isActive(){ return this._mode !== null; },
  remainingLabel(){
    if (this._mode === 'endOfTrack') return 'Fin du titre en cours';
    if (!this._endAt) return null;
    const s = Math.max(0, Math.round((this._endAt - Date.now()) / 1000));
    return Utils.formatTime(s);
  }
};

/* ==========================================================================
   SYNCHRONISATION ENTRE ONGLETS (même appareil, même navigateur)
   NB : ceci n'est PAS une écoute partagée en ligne avec d'autres personnes —
   cela nécessiterait un serveur, absent de cette application 100% locale.
   Il s'agit d'une simple synchro play/pause/titre entre les onglets ouverts ici.
   ========================================================================== */
const TabSync = {
  channel: null,
  _applying: false,
  init(){
    if (!('BroadcastChannel' in window)) return;
    if (this.channel) return;
    try{
      this.channel = new BroadcastChannel('lecteur_musical_sync');
      this.channel.onmessage = (e) => this._handleMessage(e.data || {});
    }catch(err){ /* BroadcastChannel indisponible dans ce contexte */ }
  },
  _handleMessage(data){
    if (!AppState.settings.syncAcrossTabs) return;
    this._applying = true;
    if (data.type === 'track' && data.trackId && data.trackId !== QueueManager.currentTrackId()){
      Player.loadAndPlay(data.trackId).then(() => { if (!data.isPlaying) Player.pause(); });
    } else if (data.type === 'state'){
      if (data.isPlaying && Player.audioEl.paused) Player.play();
      if (!data.isPlaying && !Player.audioEl.paused) Player.pause();
      if (typeof data.position === 'number' && Math.abs(Player.audioEl.currentTime - data.position) > 1.5){
        Player.seek(data.position);
      }
    }
    this._applying = false;
  },
  broadcastState(){
    if (!AppState.settings.syncAcrossTabs || !this.channel || this._applying) return;
    this.channel.postMessage({ type: 'state', isPlaying: !Player.audioEl.paused, position: Player.audioEl.currentTime });
  },
  broadcastTrack(trackId){
    if (!AppState.settings.syncAcrossTabs || !this.channel) return;
    this.channel.postMessage({ type: 'track', trackId, isPlaying: !Player.audioEl.paused });
  }
};

/* ==========================================================================
   RECHERCHE / FILTRE / TRI
   ========================================================================== */
const SearchFilterSort = {
  filter(list, query, field){
    if (!query) return list;
    const q = query.toLowerCase();
    return list.filter(t => {
      const name = Utils.displayName(t).toLowerCase();
      if (field === 'title' || field === 'all') if (name.includes(q)) return true;
      if (field === 'artist' || field === 'all') if ((t.artist||'').toLowerCase().includes(q)) return true;
      if (field === 'album' || field === 'all') if ((t.album||'').toLowerCase().includes(q)) return true;
      if (field === 'format' || field === 'all') if ((t.format||'').toLowerCase().includes(q)) return true;
      if (field === 'tags' || field === 'all') if ((t.tags||[]).some(tag => tag.toLowerCase().includes(q))) return true;
      return false;
    });
  }
};

/* ==========================================================================
   UI — RENDU
   ========================================================================== */
const UI = {
  el(id){ return document.getElementById(id); },

  init(){
    this.applyTheme();
    this.applyAccent(AppState.settings.accentColor);
    this.applyTextSize(AppState.settings.textSize);
    this.applyAnimations(AppState.settings.animationsEnabled);
    this.setGreeting();
    this.renderAll();
    this.restoreLastSession();
  },

  setGreeting(){
    const h = new Date().getHours();
    const label = h < 12 ? 'Bonjour' : (h < 18 ? 'Bon après-midi' : 'Bonsoir');
    this.el('greetingTime').textContent = label;
  },

  applyTheme(){
    const t = AppState.settings.theme;
    const root = document.documentElement;
    if (t === 'auto'){
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      root.setAttribute('data-theme', prefersDark ? 'dark' : 'light');
    } else {
      root.setAttribute('data-theme', t);
    }
    this.el('themeValue').textContent = { light:'Clair', dark:'Sombre', auto:'Automatique', custom:'Personnalisé' }[t] || 'Sombre';
  },
  applyAccent(hex){
    document.documentElement.style.setProperty('--accent', hex);
    const rgb = this.hexToRgb(hex);
    if (rgb) document.documentElement.style.setProperty('--accent-rgb', `${rgb.r},${rgb.g},${rgb.b}`);
  },
  hexToRgb(hex){
    const m = hex.replace('#','').match(/.{1,2}/g);
    if (!m) return null;
    return { r: parseInt(m[0],16), g: parseInt(m[1],16), b: parseInt(m[2],16) };
  },
  applyTextSize(level){
    const scale = [0.92, 1, 1.08, 1.18][level] || 1;
    document.documentElement.style.setProperty('--text-scale', scale);
  },
  applyAnimations(enabled){
    document.body.setAttribute('data-reduce-motion', enabled ? 'false' : 'true');
  },

  showScanBanner(show){ this.el('scanBanner').hidden = !show; if (show) this.el('scanCount').textContent = 'Analyse en cours…'; },
  updateScanCount(n){ this.el('scanCount').textContent = `${n} titre${n>1?'s':''} trouvé${n>1?'s':''}…`; },

  renderAll(){
    const lib = Library.all();
    const hasContent = lib.length > 0 || AppState.playlists.length > 0;
    this.el('homeEmptyState').hidden = hasContent;
    this.el('libraryContent').style.display = hasContent ? '' : 'none';
    if (!hasContent) return;

    this.el('countAll').textContent = `${lib.length} titre${lib.length>1?'s':''}`;
    this.el('countFav').textContent = `${Library.favorites().length} titre${Library.favorites().length>1?'s':''}`;
    this.el('countRecent').textContent = `${Library.recent().length} titre${Library.recent().length>1?'s':''}`;
    this.el('countNew').textContent = `${Library.newest().length} titre${Library.newest().length>1?'s':''}`;

    this.renderPlaylists();
    this.renderVirtualFolders();
    this.renderTrackListIfActive();
  },

  renderPlaylists(){
    const wrap = this.el('playlistList');
    wrap.innerHTML = '';
    const newBtn = document.createElement('button');
    newBtn.className = 'list-row dashed';
    newBtn.innerHTML = `<div class="row-thumb">＋</div><div class="row-text"><p class="row-title">Nouvelle playlist</p></div>`;
    newBtn.onclick = () => Sheets.promptCreatePlaylist();
    wrap.appendChild(newBtn);

    AppState.playlists.forEach(p => {
      const row = document.createElement('div');
      row.className = 'list-row';
      row.innerHTML = `
        <div class="row-thumb">♪</div>
        <div class="row-text"><p class="row-title">${Utils.escapeHtml(p.name)}</p><p class="row-sub">${p.trackIds.length} titre${p.trackIds.length>1?'s':''}</p></div>
        <span class="row-play"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7Z" fill="currentColor"/></svg></span>
      `;
      row.querySelector('.row-play').onclick = (e) => { e.stopPropagation(); if (p.trackIds.length) QueueManager.playNow(p.trackIds, {type:'playlist', id:p.id}, 0); };
      row.onclick = () => UI.showTrackList(p.name, p.trackIds, {type:'playlist', id:p.id});
      wrap.appendChild(row);
    });
  },

  renderVirtualFolders(){
    const section = this.el('folderSection');
    const wrap = this.el('folderList');
    if (!AppState.virtualFolders.length){ section.hidden = true; return; }
    section.hidden = false;
    wrap.innerHTML = '';
    AppState.virtualFolders.forEach(f => {
      const row = document.createElement('div');
      row.className = 'list-row';
      row.innerHTML = `<div class="row-thumb">📁</div><div class="row-text"><p class="row-title">${Utils.escapeHtml(f.name)}</p><p class="row-sub">${f.childTrackIds.length} titre${f.childTrackIds.length>1?'s':''}</p></div>`;
      row.onclick = () => UI.showTrackList(f.name, f.childTrackIds, {type:'folder', id:f.id});
      wrap.appendChild(row);
    });
  },

  showTrackList(title, trackIds, originContext, opts={}){
    const section = this.el('trackListSection');
    section.hidden = false;
    this.el('trackListTitle').textContent = title;
    const sortSelect = this.el('trackListSort');
    // La réorganisation manuelle (playlists) n'a de sens que si le tri suit l'ordre de la liste ;
    // on masque le sélecteur de tri dans ce cas et on affiche les poignées de glisser-déposer.
    const reorderable = originContext && originContext.type === 'playlist';
    sortSelect.hidden = reorderable;
    if (!reorderable) sortSelect.value = `${AppState.trackListSort.key}:${AppState.trackListSort.dir}`;
    const wrap = this.el('trackList');
    wrap.innerHTML = '';
    let tracks = trackIds.map(id => Library.getById(id)).filter(Boolean);
    if (!reorderable) tracks = Library.sortTracks(tracks, AppState.trackListSort.key, AppState.trackListSort.dir);
    const orderedIds = tracks.map(x => x.id);
    tracks.forEach((t, idx) => wrap.appendChild(UI.buildTrackRow(t, orderedIds, originContext, idx, { dragHandle: reorderable })));
    if (reorderable){
      UI.enableDragReorder(wrap, (from, to) => {
        PlaylistManager.reorderTrack(originContext.id, from, to);
        UI.renderTrackListIfActive();
      });
    }
    if (opts.scroll !== false) section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    // Mémorise la liste actuellement affichée (hors recherche) pour pouvoir la rafraîchir
    // automatiquement après une suppression, un renommage, un ajout à une playlist, etc.
    if (originContext && originContext.type !== 'search'){
      AppState.activeCategoryOrList = { title, originContext };
    }
  },

  // Poignées de glisser-déposer basées sur les Pointer Events (fonctionne au doigt comme à la souris).
  enableDragReorder(container, onCommit){
    const getRows = () => Array.from(container.querySelectorAll('.list-row[data-reorderable]'));
    container.querySelectorAll('.drag-handle').forEach(handle => {
      handle.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        const row = handle.closest('.list-row');
        const startIndex = getRows().indexOf(row);
        row.classList.add('dragging');
        try{ handle.setPointerCapture(e.pointerId); }catch(err){}
        const onMove = (ev) => {
          const siblings = getRows().filter(r => r !== row);
          const y = ev.clientY;
          const target = siblings.find(r => {
            const rect = r.getBoundingClientRect();
            return y < rect.top + rect.height / 2;
          });
          if (target) container.insertBefore(row, target);
          else container.appendChild(row);
        };
        const onUp = () => {
          row.classList.remove('dragging');
          handle.removeEventListener('pointermove', onMove);
          handle.removeEventListener('pointerup', onUp);
          handle.removeEventListener('pointercancel', onUp);
          const endIndex = getRows().indexOf(row);
          if (endIndex !== -1 && endIndex !== startIndex) onCommit(startIndex, endIndex);
        };
        handle.addEventListener('pointermove', onMove);
        handle.addEventListener('pointerup', onUp);
        handle.addEventListener('pointercancel', onUp);
      });
    });
  },

  // Reconstruit la liste d'IDs "vivante" correspondant à un contexte donné,
  // en repartant de la source de vérité (bibliothèque / playlist / dossier virtuel)
  // plutôt que d'un tableau figé au moment de l'ouverture.
  resolveListIds(originContext){
    if (!originContext) return null;
    switch(originContext.type){
      case 'category': {
        const map = { all: Library.all(), favorites: Library.favorites(), recent: Library.recent(), newest: Library.newest() };
        return (map[originContext.id] || []).map(t => t.id);
      }
      case 'playlist': {
        const p = AppState.playlists.find(x => x.id === originContext.id);
        return p ? [...p.trackIds] : [];
      }
      case 'folder': {
        const f = AppState.virtualFolders.find(x => x.id === originContext.id);
        return f ? [...f.childTrackIds] : [];
      }
      default: return null;
    }
  },

  renderTrackListIfActive(){
    const query = this.el('searchInput').value.trim();
    if (query){
      const filtered = SearchFilterSort.filter(Library.all(), query, AppState.homeFilterField);
      this.showTrackList('Résultats', filtered.map(t=>t.id), {type:'search', id:null}, {scroll:false});
      return;
    }
    const ctx = AppState.activeCategoryOrList;
    if (!ctx) return;
    const ids = this.resolveListIds(ctx.originContext);
    if (ids === null) return;
    if (!ids.length){
      // Plus rien à afficher (dernier titre supprimé) : on referme proprement la liste.
      this.el('trackListSection').hidden = true;
      AppState.activeCategoryOrList = null;
      return;
    }
    this.showTrackList(ctx.title, ids, ctx.originContext, {scroll:false});
  },

  buildTrackRow(track, allIdsInContext, originContext, index, opts={}){
    const row = document.createElement('div');
    row.className = 'list-row row-enter' + (track.missing ? ' row-missing' : '');
    row.style.animationDelay = Math.min(index * 18, 260) + 'ms';
    if (opts.dragHandle) row.dataset.reorderable = 'true';
    const tagsHtml = (track.tags && track.tags.length)
      ? `<p class="row-tags">${track.tags.map(tag => `<span class="tag-pill">#${Utils.escapeHtml(tag)}</span>`).join('')}</p>`
      : '';
    row.innerHTML = `
      ${opts.dragHandle ? '<span class="drag-handle" aria-label="Réorganiser">⠿</span>' : ''}
      <div class="row-thumb">${track.coverBlobId ? `<img src="${track.coverBlobId}">` : '♪'}</div>
      <div class="row-text">
        <p class="row-title">${Utils.escapeHtml(Utils.displayName(track))}${track.missing?'<span class="row-badge">absent</span>':''}</p>
        <p class="row-sub">${Utils.escapeHtml(track.artist||'')} · ${Utils.formatTime(track.duration)}</p>
        ${tagsHtml}
      </div>
      <span class="row-play"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7Z" fill="currentColor"/></svg></span>
    `;
    row.querySelector('.row-play').onclick = (e) => { e.stopPropagation(); QueueManager.playNow(allIdsInContext, originContext, index); Router.go('player'); };
    row.onclick = () => Sheets.openContextMenu(track.id);
    return row;
  },

  updateNowPlaying(track){
    this.el('playerTitle').textContent = Utils.displayName(track);
    this.el('playerArtist').textContent = track.artist || '';
    this.el('playerContextLabel').textContent = 'LECTURE EN COURS';
    const img = this.el('coverImg');
    const fallback = this.el('coverFallback');
    if (track.coverBlobId){
      img.src = track.coverBlobId; img.hidden = false; fallback.hidden = true;
      img.onload = () => {
        const color = Utils.extractDominantColor(img);
        if (color) this.el('coverGlow').style.background = `radial-gradient(circle, rgba(${color},0.55), transparent 70%)`;
      };
    } else {
      img.hidden = true; fallback.hidden = false;
      this.el('coverGlow').style.background = '';
    }
    this.updateFavIcon(track.favorite);
    this.updateRepeatShuffleUI();
  },

  renderMiniPlayer(track){
    const mini = this.el('miniPlayer');
    mini.hidden = false;
    this.el('miniTitle').textContent = Utils.displayName(track);
    this.el('miniArtist').textContent = track.artist || '';
    this.el('miniCover').style.backgroundImage = track.coverBlobId ? `url(${track.coverBlobId})` : '';
  },

  setPlayingState(isPlaying){
    this.el('playIcon').hidden = isPlaying;
    this.el('pauseIcon').hidden = !isPlaying;
    this.el('miniPlayIcon').hidden = isPlaying;
    this.el('miniPauseIcon').hidden = !isPlaying;
  },

  updateProgress(){
    const a = Player.audioEl;
    if (!a.duration) return;
    const pct = (a.currentTime / a.duration) * 100;
    this.el('progressFill').style.width = pct + '%';
    this.el('progressKnob').style.left = pct + '%';
    this.el('timeElapsed').textContent = Utils.formatTime(a.currentTime);
    this.el('timeRemaining').textContent = '-' + Utils.formatTime(a.duration - a.currentTime);
    AppState.settings.lastPositionSeconds = a.currentTime;
  },

  updateFavIcon(isFav){
    const btn = this.el('favBtn');
    btn.classList.toggle('active', !!isFav);
    btn.querySelector('svg path').setAttribute('fill', isFav ? 'currentColor' : 'none');
  },

  updateRepeatShuffleUI(){
    this.el('shuffleBtn').classList.toggle('active', AppState.queue.shuffle);
    const mode = AppState.queue.repeatMode;
    this.el('repeatBtn').classList.toggle('active', mode !== 'off');
    this.el('repeatBadge').hidden = mode !== 'one';
  },

  renderQueueSheet(){
    const wrap = this.el('queueList');
    wrap.innerHTML = '';
    const q = AppState.queue;
    this.el('queueOrigin').textContent = q.originContext ? `Origine : ${q.originContext.type}` : '';
    q.trackIds.forEach((id, i) => {
      const t = Library.getById(id);
      if (!t) return;
      const row = document.createElement('div');
      row.className = 'list-row';
      row.dataset.reorderable = 'true';
      if (i === q.currentIndex) row.style.background = 'var(--surface-2)';
      row.innerHTML = `
        <span class="drag-handle" aria-label="Réorganiser">⠿</span>
        <div class="row-thumb">${t.coverBlobId?`<img src="${t.coverBlobId}">`:'♪'}</div>
        <div class="row-text"><p class="row-title">${Utils.escapeHtml(Utils.displayName(t))}</p><p class="row-sub">${Utils.escapeHtml(t.artist||'')}</p></div>
      `;
      row.querySelector('.row-text').onclick = () => { QueueManager.setQueue(q.trackIds, q.originContext, i); Player.loadAndPlay(id); UI.renderQueueSheet(); };
      row.querySelector('.row-thumb').onclick = () => row.querySelector('.row-text').click();
      wrap.appendChild(row);
    });
    UI.enableDragReorder(wrap, (from, to) => {
      QueueManager.reorder(from, to);
      UI.renderQueueSheet();
    });
  },

  renderEqSheet(){
    const wrap = this.el('eqBands');
    wrap.innerHTML = '';
    const labels = ['60','250','1K','4K','8K','14K'];
    AppState.settings.eqBands.forEach((val, i) => {
      const band = document.createElement('div');
      band.className = 'eq-band';
      band.innerHTML = `<input type="range" min="-12" max="12" step="1" value="${val}"><span>${labels[i]}</span>`;
      band.querySelector('input').oninput = (e) => Player.applyEq(i, parseFloat(e.target.value));
      wrap.appendChild(band);
    });
  },

  renderInfoSheet(track){
    const wrap = this.el('infoGrid');
    const rows = [
      ['Artiste', track.artist || '—'],
      ['Album', track.album || '—'],
      ['Durée', Utils.formatTime(track.duration)],
      ['Format', (track.format||'—').toUpperCase()],
      ['Taille', Utils.formatBytes(track.size)],
      ['Ajouté le', new Date(track.dateAdded).toLocaleDateString('fr-FR')],
    ];
    wrap.innerHTML = rows.map(([k,v]) => `<div class="info-row"><span>${k}</span><span>${Utils.escapeHtml(String(v))}</span></div>`).join('');
  },

  renderFxSheet(){
    const s = AppState.settings;
    UI.el('fxSpeedSlider').value = Math.round((s.fxSpeed || 1) * 100);
    UI.el('fxSpeedValue').textContent = (s.fxSpeed || 1).toFixed(2) + '×';
    UI.el('fxEchoSlider').value = s.fxEcho || 0;
    UI.el('fxEchoValue').textContent = (s.fxEcho || 0) + '%';
    UI.el('fxReverbSlider').value = s.fxReverb || 0;
    UI.el('fxReverbValue').textContent = (s.fxReverb || 0) + '%';
  },

  updateSleepStatus(){
    const label = SleepTimer.remainingLabel();
    UI.el('sleepStatus').textContent = label ? `Actif — ${label}` : 'Aucun minuteur actif';
  },

  renderStatsSheet(){
    const lib = Library.all();
    const totalDuration = lib.reduce((s,t) => s + (t.duration||0), 0);
    const totalPlays = lib.reduce((s,t) => s + (t.playCount||0), 0);
    const listenedSeconds = lib.reduce((s,t) => s + (t.duration||0) * (t.playCount||0), 0);
    const rows = [
      ['Titres dans la bibliothèque', String(lib.length)],
      ['Durée totale de la bibliothèque', Utils.formatDuration(totalDuration)],
      ['Favoris', String(Library.favorites().length)],
      ['Lectures totales', String(totalPlays)],
      ["Temps d'écoute estimé", Utils.formatDuration(listenedSeconds)],
    ];
    this.el('statsSummary').innerHTML = rows.map(([k,v]) => `<div class="info-row"><span>${k}</span><span>${Utils.escapeHtml(v)}</span></div>`).join('');

    const top = [...lib].filter(t => t.playCount > 0).sort((a,b) => b.playCount - a.playCount).slice(0, 10);
    const wrap = this.el('statsTopTracks');
    wrap.innerHTML = '';
    if (!top.length){
      wrap.innerHTML = '<p class="row-sub">Aucune écoute enregistrée pour l\'instant.</p>';
      return;
    }
    top.forEach((t, i) => {
      const row = document.createElement('div');
      row.className = 'list-row';
      row.innerHTML = `
        <div class="row-thumb">${t.coverBlobId ? `<img src="${t.coverBlobId}">` : (i+1)}</div>
        <div class="row-text"><p class="row-title">${Utils.escapeHtml(Utils.displayName(t))}</p><p class="row-sub">${t.playCount} écoute${t.playCount>1?'s':''}</p></div>
      `;
      wrap.appendChild(row);
    });
  },

  restoreLastSession(){
    const s = AppState.settings;
    if (s.autoResume && s.lastPlayedTrackId){
      const t = Library.getById(s.lastPlayedTrackId);
      if (t){
        this.updateNowPlaying(t);
        this.renderMiniPlayer(t);
        Player.audioEl.volume = s.lastVolume ?? s.defaultVolume;
      }
    }
    this.renderSettingsValues();
  },

  renderSettingsValues(){ renderSettingsValues(); }
};
function renderSettingsValues(){
  const s = AppState.settings;
  UI.el('crossfadeValue').textContent = s.crossfadeSeconds + ' s';
  UI.el('crossfadeSlider').value = s.crossfadeSeconds;
  UI.el('defaultVolumeSlider').value = Math.round(s.defaultVolume*100);
  UI.el('normalizeToggle').checked = s.normalizeVolume;
  UI.el('autoResumeToggle').checked = s.autoResume;
  UI.el('autoplayToggle').checked = s.autoplayNext;
  UI.el('notifToggle').checked = s.notificationsEnabled;
  UI.el('syncTabsToggle').checked = s.syncAcrossTabs;
  UI.el('animToggle').checked = s.animationsEnabled;
  UI.el('textSizeSlider').value = s.textSize;
  UI.el('accentPicker').value = s.accentColor;
  UI.el('bgBehaviorValue').textContent = s.backgroundBehavior === 'continue' ? 'Continuer' : 'Pause au verrouillage';
  UI.el('watchedCount').textContent = s.watchedFolderIds.length;
  UI.el('linksCount').textContent = Library.all().filter(t=>t.source==='url').length;
  UI.el('eqValue').textContent = s.eqPreset === 'flat' ? 'Personnalisé' : s.eqPreset;
}

/* ==========================================================================
   ROUTER
   ========================================================================== */
const Router = {
  go(view){
    document.querySelectorAll('.view').forEach(v => v.dataset.active = 'false');
    document.getElementById('view-' + view).dataset.active = 'true';
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.nav === view));
    AppState.currentView = view;
    window.scrollTo(0,0);
  }
};

/* ==========================================================================
   SHEETS (feuilles modales)
   ========================================================================== */
const Sheets = {
  _current: null, _contextTrackId: null,
  open(id){
    UI.el('sheetBackdrop').hidden = false;
    UI.el(id).hidden = false;
    this._current = id;
  },
  closeAll(){
    document.querySelectorAll('.sheet').forEach(s => s.hidden = true);
    UI.el('sheetBackdrop').hidden = true;
    this._current = null;
  },
  openContextMenu(trackId){
    this._contextTrackId = trackId;
    this.open('sheetContextMenu');
  },
  openAddSource(){ this.open('sheetAddSource'); },
  openAddUrl(){ this.closeAll(); this.open('sheetAddUrl'); },
  openQueue(){ UI.renderQueueSheet(); this.open('sheetQueue'); },
  openEq(){ UI.renderEqSheet(); this.open('sheetEq'); },
  openVisualizer(){ this.open('sheetVisualizer'); Visualizer.start(); },
  openInfo(trackId){
    const t = Library.getById(trackId);
    if (t){ UI.renderInfoSheet(t); this.open('sheetInfo'); }
  },
  openLyrics(trackId){
    const t = Library.getById(trackId);
    if (!t) return;
    this._contextTrackId = trackId;
    UI.el('lyricsTextarea').value = t.lyrics || '';
    this.closeAll(); this.open('sheetLyrics');
  },
  promptTags(trackId){
    const t = Library.getById(trackId);
    if (!t) return;
    this._contextTrackId = trackId;
    UI.el('promptTitle').textContent = 'Tags (séparés par des virgules)';
    UI.el('promptInput').value = (t.tags || []).join(', ');
    UI.el('promptInput').dataset.mode = 'tags';
    this.closeAll(); this.open('sheetPrompt');
  },
  openFx(){ UI.renderFxSheet(); this.open('sheetFx'); },
  openSleep(){ UI.updateSleepStatus(); this.open('sheetSleep'); },
  openStats(){ UI.renderStatsSheet(); this.open('sheetStats'); },
  promptRename(trackId){
    this._contextTrackId = trackId;
    const t = Library.getById(trackId);
    UI.el('promptTitle').textContent = 'Renommer';
    UI.el('promptInput').value = Utils.displayName(t);
    UI.el('promptInput').dataset.mode = 'rename';
    this.closeAll(); this.open('sheetPrompt');
  },
  promptCreatePlaylist(){
    UI.el('promptTitle').textContent = 'Nouvelle playlist';
    UI.el('promptInput').value = '';
    UI.el('promptInput').dataset.mode = 'newPlaylist';
    this.open('sheetPrompt');
  },
  openPlaylistPicker(trackId){
    this._contextTrackId = trackId;
    const wrap = UI.el('playlistPickerList');
    wrap.innerHTML = '';
    AppState.playlists.forEach(p => {
      const row = document.createElement('div');
      row.className = 'list-row';
      row.innerHTML = `<div class="row-thumb">♪</div><div class="row-text"><p class="row-title">${Utils.escapeHtml(p.name)}</p></div>`;
      row.onclick = () => { PlaylistManager.addTrack(p.id, trackId); Toast.show('Ajouté à ' + p.name); Sheets.closeAll(); UI.renderAll(); };
      wrap.appendChild(row);
    });
    this.closeAll(); this.open('sheetPlaylistPicker');
  }
};

/* ==========================================================================
   VISUALIZER
   ========================================================================== */
const Visualizer = {
  _raf: null,
  start(){
    const canvas = UI.el('visualizerCanvas');
    const ctx = canvas.getContext('2d');
    canvas.width = canvas.clientWidth * devicePixelRatio;
    canvas.height = 120 * devicePixelRatio;
    const draw = () => {
      this._raf = requestAnimationFrame(draw);
      const data = Player.getAnalyserData();
      ctx.clearRect(0,0,canvas.width, canvas.height);
      if (!data || !AppState.settings.visualizerEnabled) return;
      const barW = canvas.width / data.length;
      ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#E8A855';
      for (let i=0;i<data.length;i++){
        const h = (data[i]/255) * canvas.height;
        ctx.globalAlpha = 0.85;
        ctx.fillRect(i*barW, canvas.height-h, barW*0.7, h);
      }
    };
    draw();
  },
  stop(){ if (this._raf) cancelAnimationFrame(this._raf); }
};

/* ==========================================================================
   INITIALISATION & EVENEMENTS
   ========================================================================== */
function wireEvents(){
  document.querySelectorAll('.nav-btn').forEach(btn => btn.onclick = () => Router.go(btn.dataset.nav));
  UI.el('miniPlayer').onclick = () => Router.go('player');
  UI.el('collapsePlayerBtn').onclick = () => Router.go('home');

  // Recherche
  const onSearch = Utils.debounce(() => {
    const q = UI.el('searchInput').value.trim();
    UI.el('searchChips').hidden = !q;
    if (q){ UI.renderTrackListIfActive(); }
    else if (AppState.activeCategoryOrList){ UI.renderTrackListIfActive(); }
    else { UI.el('trackListSection').hidden = true; }
  }, 180);
  UI.el('searchInput').addEventListener('input', onSearch);
  UI.el('searchInput').addEventListener('focus', () => UI.el('searchChips').hidden = false);
  document.querySelectorAll('#searchChips .chip').forEach(chip => {
    chip.onclick = () => {
      document.querySelectorAll('#searchChips .chip').forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      AppState.homeFilterField = chip.dataset.filter;
      UI.renderTrackListIfActive();
    };
  });

  // Segmented
  UI.el('librarySegmented').addEventListener('click', (e) => {
    const btn = e.target.closest('.segmented-btn');
    if (!btn) return;
    document.querySelectorAll('.segmented-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    const isFolders = btn.dataset.segment === 'folders';
    UI.el('segmentedPill').style.transform = isFolders ? 'translateX(100%)' : 'none';
    UI.el('playlistSection').hidden = isFolders;
    UI.el('folderSection').hidden = !isFolders || !AppState.virtualFolders.length;
  });

  // Ajout de source
  UI.el('addSourceBtn').onclick = () => Sheets.openAddSource();
  UI.el('emptyAddBtn').onclick = () => Sheets.openAddSource();
  UI.el('pickFolderBtn').onclick = () => { Sheets.closeAll(); FileSystemManager.pickDirectory(); };
  UI.el('pickUrlBtn').onclick = () => Sheets.openAddUrl();
  UI.el('folderFallbackInput').addEventListener('change', (e) => FileSystemManager.handleFallbackFiles(e.target.files));
  UI.el('confirmUrlBtn').onclick = () => {
    const url = UI.el('urlInput').value.trim();
    const title = UI.el('urlTitleInput').value.trim();
    if (url) RemoteAudio.addFromUrl(url, title);
    UI.el('urlInput').value = ''; UI.el('urlTitleInput').value = '';
    Sheets.closeAll();
  };

  // Catégories
  UI.el('categoryGrid').addEventListener('click', (e) => {
    const card = e.target.closest('.category-card');
    if (!card) return;
    const type = card.dataset.category;
    const map = { all: Library.all(), favorites: Library.favorites(), recent: Library.recent(), newest: Library.newest() };
    const list = map[type] || [];
    if (e.target.closest('.category-play')){
      if (list.length) QueueManager.playNow(list.map(t=>t.id), {type:'category', id:type}, 0);
      Router.go('player');
    } else {
      UI.showTrackList(card.querySelector('.category-title').textContent, list.map(t=>t.id), {type:'category', id:type});
    }
  });

  // Backdrop
  UI.el('sheetBackdrop').onclick = () => Sheets.closeAll();

  // Menu contextuel
  UI.el('sheetContextMenu').addEventListener('click', (e) => {
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (!action) return;
    const id = Sheets._contextTrackId;
    if (action === 'rename') Sheets.promptRename(id);
    else if (action === 'addToPlaylist') Sheets.openPlaylistPicker(id);
    else if (action === 'info') Sheets.openInfo(id);
    else if (action === 'share'){
      const t = Library.getById(id);
      if (navigator.share) navigator.share({ title: Utils.displayName(t), text: t.artist || '' }).catch(()=>{});
      else Toast.show("Partage non pris en charge par ce navigateur.");
      Sheets.closeAll();
    }
    else if (action === 'remove'){ Library.removeTrack(id); Toast.show('Supprimé de la bibliothèque.'); Sheets.closeAll(); UI.renderAll(); }
    else if (action === 'addToFolder'){ Toast.show('Choisissez un dossier virtuel depuis les Dossiers.'); Sheets.closeAll(); }
    else if (action === 'tags') Sheets.promptTags(id);
    else if (action === 'lyrics') Sheets.openLyrics(id);
  });

  // Prompt (renommer / nouvelle playlist / tags)
  UI.el('promptConfirmBtn').onclick = () => {
    const val = UI.el('promptInput').value.trim();
    const mode = UI.el('promptInput').dataset.mode;
    if (mode === 'rename' && val) Library.renameTrack(Sheets._contextTrackId, val);
    if (mode === 'newPlaylist' && val) PlaylistManager.create(val);
    if (mode === 'tags'){
      const tags = val ? val.split(',').map(s => s.trim()).filter(Boolean) : [];
      Library.setTags(Sheets._contextTrackId, tags);
    }
    Sheets.closeAll(); UI.renderAll();
  };

  // Paroles
  UI.el('lyricsSaveBtn').onclick = () => {
    Library.setLyrics(Sheets._contextTrackId, UI.el('lyricsTextarea').value);
    Toast.show('Paroles enregistrées.');
    Sheets.closeAll();
  };
  UI.el('lyricsCopyBtn').onclick = async () => {
    const text = UI.el('lyricsTextarea').value;
    if (!text.trim()){ Toast.show('Aucune parole à copier.'); return; }
    try{
      await navigator.clipboard.writeText(text);
      Toast.show('Paroles copiées.');
    }catch(err){
      Toast.show('Copie impossible sur ce navigateur.', 'error');
    }
  };

  // Tri de la liste de titres
  UI.el('trackListSort').addEventListener('change', (e) => {
    const [key, dir] = e.target.value.split(':');
    AppState.trackListSort = { key, dir };
    UI.renderTrackListIfActive();
  });

  // Effets sonores (« DJ »)
  const FX_PRESETS = {
    normal: { label: 'Normal', speed: 100, echo: 0, reverb: 0 },
    club: { label: 'Club', speed: 100, echo: 35, reverb: 45 },
    chambre: { label: 'Chambre', speed: 100, echo: 10, reverb: 70 },
    ralenti: { label: 'Ralenti', speed: 80, echo: 0, reverb: 15 },
    turbo: { label: 'Turbo', speed: 130, echo: 0, reverb: 0 },
  };
  const fxPresetWrap = UI.el('fxPresets');
  Object.entries(FX_PRESETS).forEach(([key, p]) => {
    const btn = document.createElement('button');
    btn.className = 'eq-preset';
    btn.textContent = p.label;
    btn.onclick = () => {
      Player.setSpeed(p.speed / 100);
      Player.setEcho(p.echo);
      Player.setReverb(p.reverb);
      UI.renderFxSheet();
    };
    fxPresetWrap.appendChild(btn);
  });
  UI.el('fxSpeedSlider').oninput = (e) => {
    const rate = parseInt(e.target.value) / 100;
    Player.setSpeed(rate);
    UI.el('fxSpeedValue').textContent = rate.toFixed(2) + '×';
  };
  UI.el('fxEchoSlider').oninput = (e) => {
    const v = parseInt(e.target.value);
    Player.setEcho(v);
    UI.el('fxEchoValue').textContent = v + '%';
  };
  UI.el('fxReverbSlider').oninput = (e) => {
    const v = parseInt(e.target.value);
    Player.setReverb(v);
    UI.el('fxReverbValue').textContent = v + '%';
  };
  UI.el('fxResetBtn').onclick = () => {
    Player.setSpeed(1); Player.setEcho(0); Player.setReverb(0);
    UI.renderFxSheet();
  };
  UI.el('fxOpenBtn').onclick = () => Sheets.openFx();

  // Minuteur de sommeil
  UI.el('sleepOpenBtn').onclick = () => Sheets.openSleep();
  UI.el('sleepOptions').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-min]');
    if (!btn) return;
    SleepTimer.start(parseInt(btn.dataset.min));
    Sheets.closeAll();
  });
  UI.el('sleepEndOfTrackBtn').onclick = () => { SleepTimer.startEndOfTrack(); Sheets.closeAll(); };
  UI.el('sleepCancelBtn').onclick = () => { SleepTimer.cancel(); Sheets.closeAll(); };
  setInterval(() => { if (Sheets._current === 'sheetSleep') UI.updateSleepStatus(); }, 1000);

  // Statistiques d'écoute
  UI.el('rowStats').onclick = () => Sheets.openStats();

  // Synchronisation entre onglets (même appareil)
  UI.el('syncTabsToggle').onchange = (e) => {
    AppState.settings.syncAcrossTabs = e.target.checked;
    persistSettings();
    if (e.target.checked) TabSync.init();
    Toast.show(e.target.checked ? 'Synchronisation entre onglets activée.' : 'Synchronisation désactivée.');
  };

  // Lecteur — contrôles
  UI.el('playBtn').onclick = () => Player.togglePlay();
  UI.el('miniPlayBtn').onclick = (e) => { e.stopPropagation(); Player.togglePlay(); };
  UI.el('prevBtn').onclick = () => Player.previous();
  UI.el('nextBtn').onclick = () => Player.next();
  UI.el('shuffleBtn').onclick = () => { QueueManager.toggleShuffle(); UI.updateRepeatShuffleUI(); };
  UI.el('repeatBtn').onclick = () => { QueueManager.cycleRepeat(); UI.updateRepeatShuffleUI(); };
  UI.el('favBtn').onclick = () => {
    const id = QueueManager.currentTrackId();
    if (!id) return;
    const isFav = Library.toggleFavorite(id);
    UI.updateFavIcon(isFav);
    UI.el('favBtn').classList.add('pulse');
    setTimeout(()=>UI.el('favBtn').classList.remove('pulse'), 350);
  };
  UI.el('infoBtn').onclick = () => Sheets.openInfo(QueueManager.currentTrackId());
  UI.el('queueBtn').onclick = () => Sheets.openQueue();
  UI.el('queueOpenBtn').onclick = () => Sheets.openQueue();
  UI.el('eqOpenBtn').onclick = () => Sheets.openEq();
  UI.el('visualOpenBtn').onclick = () => Sheets.openVisualizer();
  UI.el('playerMenuBtn').onclick = () => { const id = QueueManager.currentTrackId(); if (id) Sheets.openContextMenu(id); };

  // Barre de progression (tap + drag)
  const progressTrack = UI.el('progressTrack');
  function seekFromEvent(e){
    const rect = progressTrack.getBoundingClientRect();
    const x = (e.touches ? e.touches[0].clientX : e.clientX) - rect.left;
    const pct = Math.min(1, Math.max(0, x / rect.width));
    if (Player.audioEl.duration) Player.seek(pct * Player.audioEl.duration);
  }
  progressTrack.addEventListener('click', seekFromEvent);

  // Egaliseur presets
  const EQ_PRESETS = {
    flat: [0,0,0,0,0,0], bass: [6,4,0,0,-2,-2], vocal: [-2,0,4,4,2,0], treble: [-2,-2,0,2,5,6]
  };
  const presetWrap = UI.el('eqPresets');
  Object.keys(EQ_PRESETS).forEach(key => {
    const btn = document.createElement('button');
    btn.className = 'eq-preset';
    btn.textContent = { flat:'Plat', bass:'Basses', vocal:'Voix', treble:'Aigus' }[key];
    btn.onclick = () => {
      AppState.settings.eqBands = [...EQ_PRESETS[key]];
      AppState.settings.eqPreset = key;
      persistSettings();
      UI.renderEqSheet();
      AppState.settings.eqBands.forEach((g,i) => { if (Player.filters[i]) Player.filters[i].gain.value = g; });
    };
    presetWrap.appendChild(btn);
  });
  UI.el('eqResetBtn').onclick = () => {
    AppState.settings.eqBands = [0,0,0,0,0,0]; persistSettings(); UI.renderEqSheet();
    Player.filters.forEach(f => f.gain.value = 0);
  };

  // Paramètres — Général
  UI.el('rowTheme').onclick = () => Sheets.open('sheetThemePicker');
  document.querySelectorAll('.theme-opt').forEach(btn => btn.onclick = () => {
    AppState.settings.theme = btn.dataset.theme; persistSettings(); UI.applyTheme(); Sheets.closeAll();
    document.querySelectorAll('.theme-opt').forEach(b=>b.classList.toggle('active', b===btn));
  });
  UI.el('accentPicker').oninput = (e) => { AppState.settings.accentColor = e.target.value; persistSettings(); UI.applyAccent(e.target.value); };
  UI.el('textSizeSlider').oninput = (e) => { AppState.settings.textSize = parseInt(e.target.value); persistSettings(); UI.applyTextSize(AppState.settings.textSize); };
  UI.el('animToggle').onchange = (e) => { AppState.settings.animationsEnabled = e.target.checked; persistSettings(); UI.applyAnimations(e.target.checked); };

  // Paramètres — Lecture
  UI.el('crossfadeSlider').oninput = (e) => { AppState.settings.crossfadeSeconds = parseInt(e.target.value); UI.el('crossfadeValue').textContent = e.target.value + ' s'; persistSettings(); };
  UI.el('defaultVolumeSlider').oninput = (e) => { const v = parseInt(e.target.value)/100; AppState.settings.defaultVolume = v; Player.setVolume(v); };
  UI.el('normalizeToggle').onchange = (e) => { AppState.settings.normalizeVolume = e.target.checked; persistSettings(); };
  UI.el('autoResumeToggle').onchange = (e) => { AppState.settings.autoResume = e.target.checked; persistSettings(); };
  UI.el('autoplayToggle').onchange = (e) => { AppState.settings.autoplayNext = e.target.checked; persistSettings(); };
  UI.el('notifToggle').onchange = (e) => { AppState.settings.notificationsEnabled = e.target.checked; persistSettings(); };
  UI.el('rowBackground').onclick = () => {
    AppState.settings.backgroundBehavior = AppState.settings.backgroundBehavior === 'continue' ? 'pauseOnLock' : 'continue';
    persistSettings(); renderSettingsValues();
  };

  // Données & confidentialité
  UI.el('rowExport').onclick = () => {
    const blob = new Blob([JSON.stringify({ settings: AppState.settings, playlists: AppState.playlists }, null, 2)], { type:'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'preferences-lecteur.json'; a.click();
  };
  UI.el('rowImport').onclick = () => UI.el('importFileInput').click();
  UI.el('importFileInput').addEventListener('change', async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try{
      const data = JSON.parse(await file.text());
      if (data.settings) AppState.settings = { ...DEFAULT_SETTINGS, ...data.settings };
      if (data.playlists) AppState.playlists = data.playlists;
      persistSettings(); persistPlaylists();
      UI.init();
      Toast.show('Préférences importées.');
    }catch(err){ Toast.show('Fichier invalide.', 'error'); }
  });
  UI.el('rowClearCache').onclick = async () => {
    await DB.clear('covers');
    Toast.show('Cache vidé.');
    renderSettingsValues();
  };
  UI.el('rowStorage').onclick = async () => {
    if (navigator.storage?.estimate){
      const est = await navigator.storage.estimate();
      Toast.show(`Stockage utilisé : ${Utils.formatBytes(est.usage)} / ${Utils.formatBytes(est.quota)}`);
    }
    if (navigator.storage?.persist) navigator.storage.persist();
  };
  UI.el('rowReset').onclick = () => {
    if (confirm('Réinitialiser entièrement l\'application ? Vos préférences et votre bibliothèque locale seront effacées (vos fichiers ne sont jamais supprimés).')){
      localStorage.clear();
      DB.clear('handles'); DB.clear('covers');
      location.reload();
    }
  };
  UI.el('rowRate').onclick = () => Toast.show('Merci pour votre soutien !');

  // Visibilité — ne jamais couper la lecture
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible'){
      UI.updateProgress();
    }
  });

  window.addEventListener('beforeunload', () => {
    persistSettings(); persistQueue();
  });
}

document.addEventListener('DOMContentLoaded', () => {
  Storage.init();
  loadPersistedState();
  Player.init();
  MediaSessionManager.init();
  if (AppState.settings.syncAcrossTabs) TabSync.init();
  wireEvents();
  UI.init();
  Router.go('home');
  registerServiceWorker();
});

/* ==========================================================================
   PWA : enregistrement du Service Worker
   ========================================================================== */
function registerServiceWorker(){
  if (!('serviceWorker' in navigator)) return;

  window.addEventListener('load', async () => {
    try {
      const registration = await navigator.serviceWorker.register('sw.js');

      // Un nouveau Service Worker a été trouvé (nouvelle version déployée) :
      // on le laisse s'installer, puis on prévient l'utilisateur qu'une mise
      // à jour est prête au prochain rechargement.
      registration.addEventListener('updatefound', () => {
        const newWorker = registration.installing;
        if (!newWorker) return;
        newWorker.addEventListener('statechange', () => {
          if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
            Toast.show('Une nouvelle version est disponible. Rechargez l\'application pour la mettre à jour.');
          }
        });
      });
    } catch (err) {
      console.warn('[PWA] Échec de l\'enregistrement du Service Worker :', err);
    }
  });

  // Quand le nouveau Service Worker prend le contrôle (après skipWaiting),
  // on recharge une seule fois pour servir la nouvelle version des fichiers.
  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });
}
