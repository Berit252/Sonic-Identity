import { TowerArchive } from './archive.js';
import { FieldAudio } from './field-audio.js';
import { mixGains } from './layers.js';
import { PLAYER_SLOT } from './recordings.js';
import { CAPACITY, candidates, incoming, labelOf, sources, titleOf, unusedTakes, sourceKey } from './rotation.js';

const get = id=>document.getElementById(id);
const pad = n=>String(n).padStart(2,'0');
const button = (name, action)=>{
  const b=document.createElement('button');
  b.type='button';
  b.textContent=name;
  b.onclick=action;
  return b;
};

function drawWave(buffer) {
  const canvas=get('incoming-wave'), c=canvas.getContext('2d');
  const {width,height}=canvas;
  const samples=buffer?.getChannelData(0);
  c.clearRect(0,0,width,height);
  const peaks=[];
  for(let i=0;i<62;i++) {
    let value=0;
    if(samples) for(let j=Math.floor(i*samples.length/62);j<(i+1)*samples.length/62;j+=4)
      value+=samples[j]*samples[j];
    peaks.push(Math.sqrt(value));
  }
  const max=Math.max(...peaks,.001);
  c.fillStyle='#f1f1f1';
  peaks.forEach((v,i)=>{
    const h=4+Math.round(v/max*(height-8));
    c.fillRect(i*10+2,(height-h)/2,5,h);
  });
}

// Archive previews use the same rolling mix as the tower. Both tracks
// start together and the shorter track repeats until the preview ends.
async function previewBuffer(audio,layers) {
  const buffers=await Promise.all(layers.map(layer=>audio.load(layer)));
  if(buffers.length===1) return buffers[0];
  const rate=audio.ctx.sampleRate;
  const seconds=Math.min(15,Math.max(...buffers.map(b=>b.duration)));
  const ctx=new OfflineAudioContext(2,Math.ceil(rate*seconds),rate);
  const gains=mixGains(buffers.length);
  buffers.forEach((buffer,i)=>{
    const source=ctx.createBufferSource(), volume=ctx.createGain();
    source.buffer=buffer;
    source.loop=true;
    volume.gain.value=gains[i];
    source.connect(volume).connect(ctx.destination);
    source.start();
  });
  return ctx.startRendering();
}

export class Visit {
  constructor(film, allowEntry) {
    this.film=film;
    this.allowEntry=allowEntry;
    this.audio=new FieldAudio();
    this.sheet=get('arrival');
    this.list=get('backups');
    this.confirm=get('backup-confirm');
    this.serial=0;
    this.pending=true;
    this.started=false;
    for(const dialog of [this.sheet,this.list,this.confirm]){
      dialog.addEventListener('keydown',e=>e.stopPropagation());
      dialog.addEventListener('cancel',e=>{
        if(this.busy || (dialog===this.sheet && !this.started)) e.preventDefault();
      });
      dialog.addEventListener('close',()=>this.stop());
    }
    document.addEventListener('visibilitychange',()=>{if(document.hidden) this.stop();});
    get('another-sound').onclick=()=>this.chooseSound(1);
    get('another-block').onclick=()=>this.chooseBlock(1);
    get('visit-play').onclick=e=>this.preview(e.currentTarget,[this.sound]);
    get('old-play').onclick=e=>this.preview(e.currentTarget,sources(this.block));
    get('visit-archive').onclick=()=>this.openArchive(this.full);
    get('visit-later').onclick=()=>this.started ? this.sheet.close() : this.begin(true);
    get('visit-add').onclick=()=>this.full ? this.openArchive(true) : this.begin();
    get('backups-close').onclick=()=>this.list.close();
    get('backup-no').onclick=()=>this.confirm.close();
    get('past-sounds').onclick=()=>{get('account').close();this.openArchive(false);};
    get('resume-sound').onclick=()=>{
      get('account').close();
      this.play.controls.clearPreview();
      this.populate();
      this.sheet.showModal();
    };
    get('profile').addEventListener('click',()=>{
      this.stop();
      get('resume-sound').hidden=!this.pending;
      get('past-count').textContent=this.count;
    });
    get('account').addEventListener('close',()=>this.afterLogin());
    // Reserve exactly the card's height, including longer labels and the
    // full-archive message. The glass cover keeps its natural proportions.
    this.observer=new ResizeObserver(()=>this.fitCover());
    this.observer.observe(this.sheet);
    this.fitCover();
    this.loadProfile();
  }

  fitCover() {
    if(this.started) return;
    this.film.root.style.setProperty('--picker-height',this.sheet.offsetHeight+'px');
    this.film.cover?.resize();
  }

  async loadProfile() {
    this.busy=true;
    const archive=this.archive=new TowerArchive();
    this.audio.archive=archive;
    this.refresh();
    await archive.open();
    if(archive!==this.archive) return;
    this.board={blocks:archive.openingBlocks(),audio:this.audio};
    this.busy=false;
    await this.populate();
  }

  async afterLogin() {
    if(this.started) return;
    const request=this.request;
    this.request=null;
    const result=get('account').returnValue;
    if(!result) return;
    if(result==='signed-in') {
      const oldBlock=this.block?.id, oldSound=sourceKey(this.sound || {});
      await this.loadProfile();
      // A returning listener must see the actual replacement before agreeing
      // to it. An empty new account can continue with its exact preview.
      if(this.archive.mixes || this.archive.carrier || this.archive.saved ||
        this.block.id!==oldBlock || sourceKey(this.sound)!==oldSound) return;
    }
    if(request) this.begin(request.later);
  }

  get count(){return this.archive.history.length+' / '+CAPACITY;}
  get full(){return this.archive.history.length>=CAPACITY;}
  get canDefer(){return this.full || this.failed || (this.archive.owner && !this.archive.db);}

  populate() {
    const {archive,board}=this;
    this.targets=candidates(board.blocks,archive.history,archive.activity,PLAYER_SLOT);
    this.sounds=incoming(board.blocks,archive.recent,archive.history);
    const first=this.sound && this.sounds.findIndex(s=>sourceKey(s)===sourceKey(this.sound));
    const target=this.block && this.targets.findIndex(b=>b.id===this.block.id);
    this.soundIndex=this.pickedSound && first>=0 ? first : 0;
    this.targetIndex=this.pickedBlock && target>=0 ? target : 0;
    this.sound=null;
    get('visit-no').textContent='Visit '+pad(archive.round+1);
    this.chooseBlock(0);
    return this.chooseSound(0);
  }

  refresh(message='') {
    const locked=!!this.busy;
    get('visit-archive').textContent='Archive '+this.count;
    get('visit-status').textContent=message || (this.full ? 'Archive full. Choose one to clear.' : '');
    get('visit-later').hidden=!this.started && (!this.canDefer || (locked && !this.full));
    get('visit-add').textContent=this.full ? 'Make room' : 'start to collect';
    for(const el of this.sheet.querySelectorAll('button')) el.disabled=locked;
    if(!this.full && !this.sound?.local) get('visit-add').disabled=true;
    get('visit-play').disabled=locked || !this.sound?.local;
    if(!this.started) get('profile').disabled=locked;
  }

  chooseBlock(step) {
    this.stop();
    if(step) this.pickedBlock=true;
    this.targetIndex=(this.targetIndex+step)%this.targets.length;
    this.block=this.targets[this.targetIndex];
    get('visit-block').textContent='Block '+pad(this.block.id+1);
    get('outgoing-title').textContent=titleOf(sources(this.block));
    if(this.sound && sources(this.block).some(l=>sourceKey(l)===sourceKey(this.sound))) this.chooseSound(1);
  }

  async chooseSound(step) {
    this.stop();
    if(step) this.pickedSound=true;
    do {
      this.soundIndex=(this.soundIndex+step)%this.sounds.length;
      step=1;
    } while(sources(this.block).some(l=>sourceKey(l)===sourceKey(this.sounds[this.soundIndex])));
    const sound=this.sound={...this.sounds[this.soundIndex]};
    get('incoming-title').textContent=labelOf(sound);
    drawWave();
    this.refresh();
    try {
      sound.local=await this.audio.load(sound);
      if (this.sound!==sound) return;
      drawWave(sound.local);
      this.failed=false;
      this.refresh();
    } catch {
      if(this.sound===sound) {
        this.failed=true;
        this.refresh('Try another sound.');
      }
    }
  }

  stop() {
    this.serial++;
    if(this.playing) {
      this.playing.setAttribute('aria-pressed','false');
      this.audio.stopPreview();
      this.playing=null;
    }
  }

  async preview(control,layers) {
    const same=this.playing===control;
    this.stop();
    if(same || this.busy) return;
    this.audio.unlock();
    const id=this.serial;
    this.playing=control;
    control.setAttribute('aria-pressed','true');
    try {
      const buffer=await previewBuffer(this.audio,layers);
      if (this.serial===id) this.audio.audition(buffer,()=>this.stop());
    } catch {
      if (id!==this.serial) return;
      this.stop();
      if(this.list.open) get('backup-info').textContent='Sound unavailable';
      else this.refresh('Sound unavailable');
    }
  }

  async begin(later=false) {
    if(this.busy || !this.pending || (!later && (this.full || !this.sound?.local))) return;
    this.stop();
    this.audio.unlock();
    if(!this.started) {
      if(!this.film.primed) this.film.prime();
      if(!this.allowEntry()) {
        this.request={later};
        return;
      }
    }
    if(!later) {
      this.busy=true;
      this.refresh();
      try {
        await this.archive.write(this.board,false,{block:this.block,next:[this.sound],arrival:true});
      } catch(error) {
        this.busy=false;
        this.failed=true;
        this.refresh(error.message.includes('tab') ? error.message : 'Not saved. Check storage and retry.');
        return;
      }
      this.pending=this.busy=false;
    }
    this.sheet.close();
    if(this.started) {
      this.activate();
      return;
    }
    this.started=true;
    this.observer.disconnect();
    this.sheet.classList.remove('landing');
    get('profile').disabled=false;
    this.film.start();
  }

  attach(play) {
    this.play=this.board=play;
    this.film=null;
    if(!this.pending) this.activate();
  }

  activate() {
    const block=this.play.blocks[this.block.id];
    this.play.focus=block;
    this.play.activate(block);
    this.play.controls.notice('Added · '+labelOf(this.sound));
  }

  openArchive(cleanup) {
    this.stop();
    this.cleanup=cleanup;
    this.drawArchive();
    this.list.showModal();
  }

  drawArchive(message='') {
    const history=this.archive.history;
    get('backup-info').textContent=message || (this.cleanup && this.full ?
      'Full. Clear one, then try again.' : history.length ? this.count+' · Swap restores the original block.' : 'No sounds here yet.');
    const rows=history.map(entry=>{
      const row=document.createElement('div');
      row.className='backup-row';
      const title=titleOf(entry.layers);
      const listen=button('',()=>this.preview(listen,entry.layers));
      listen.className='listen';
      const icon=document.createElement('span');
      icon.className='listen-icon';
      const caption=document.createElement('span');
      caption.textContent=title;
      const sub=document.createElement('small'), date=new Date(entry.at);
      sub.textContent='Block '+pad(entry.block+1)+' · '+pad(date.getMonth()+1)+'/'+pad(date.getDate())+' '+pad(date.getHours())+':'+pad(date.getMinutes());
      caption.append(sub);
      listen.append(icon,caption);
      row.append(listen);
      if(!this.cleanup) row.append(button('Swap',()=>this.ask(entry,false)));
      if(this.full) row.append(button('Clear',()=>this.ask(entry,true)));
      return row;
    });
    get('backup-list').replaceChildren(...rows);
  }

  ask(entry,clear) {
    this.stop();
    const block=this.board.blocks[entry.block];
    const remaining=this.archive.history.filter(h=>h!==entry);
    const drops=unusedTakes(entry,this.board.blocks.map(sources),remaining,this.archive.saved,this.archive.carrier);
    get('backup-question').textContent=clear ? 'Clear this backup?' : 'Swap back on block '+pad(block.id+1)+'?';
    get('backup-note').textContent=clear ? titleOf(entry.layers)+(drops.length ?
      ' · This permanently deletes '+drops.length+' unused voice recording'+(drops.length===1?'':'s')+'.' : ' · This cannot be undone.') :
      titleOf(sources(block))+' will take its place in the archive.';
    const yes=get('backup-yes');
    yes.textContent=clear?'Clear':'Swap';
    yes.onclick=async()=>{
      if(this.busy) return;
      this.busy=yes.disabled=get('backup-no').disabled=true;
      try {
        await this.archive.write(this.board,false,clear?{remove:entry}:{block,next:entry.layers,remove:entry});
        this.confirm.close();
        if(this.sheet.open) {
          this.list.close();
          if(!clear) await this.populate();
        } else if(this.cleanup) this.list.close();
        else this.drawArchive(clear?'Cleared · '+this.count:'Restored · '+this.count);
        this.play?.controls.refresh();
      } catch(error) {
        get('backup-note').textContent=error.message.includes('tab') ? error.message : 'Could not save. Try again.';
      } finally {
        this.busy=yes.disabled=get('backup-no').disabled=false;
        this.refresh();
      }
    };
    this.confirm.showModal();
  }
}
