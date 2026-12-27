import { Microphone } from './microphone.js';
import { MAX_AUDIO_SECONDS } from './audio-analysis.js';
import { VOICE_COLOR, mixGains } from './layers.js';
import { PLAYER_SLOT } from './echo-box.js';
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
  constructor(play) {
    this.play=play;
    this.archive=play.stage.archive;
    this.audio=play.audio;
    this.sheet=get('arrival');
    this.list=get('backups');
    this.confirm=get('backup-confirm');
    this.serial=0;
    this.pending=true;
    for(const dialog of [this.sheet,this.list,this.confirm]){
      dialog.addEventListener('keydown',e=>e.stopPropagation());
      dialog.addEventListener('cancel',e=>{
        if(this.busy || this.mic || (dialog===this.sheet && !this.canDefer)) e.preventDefault();
      });
      dialog.addEventListener('close',()=>this.stop());
    }
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden) {this.stop(); this.cancelMic();}
    });
    window.addEventListener('pagehide',()=>this.cancelMic());
    get('another-sound').onclick=()=>this.chooseSound(1);
    get('another-block').onclick=()=>this.chooseBlock(1);
    get('visit-play').onclick=e=>this.preview(e.currentTarget,[this.sound]);
    get('old-play').onclick=e=>this.preview(e.currentTarget,sources(this.block));
    get('visit-archive').onclick=()=>this.openArchive(this.full);
    get('visit-later').onclick=()=>this.sheet.close();
    get('visit-add').onclick=()=>this.full ? this.openArchive(true) : this.add(this.sound);
    get('visit-mic').onclick=()=>this.record();
    get('visit-stop').onclick=()=>this.mic?.stop();
    get('visit-cancel').onclick=()=>this.cancelMic();
    get('backups-close').onclick=()=>this.list.close();
    get('backup-no').onclick=()=>this.confirm.close();
    get('past-sounds').onclick=()=>{get('account').close();this.openArchive(false);};
    get('resume-sound').onclick=()=>{get('account').close();this.open();};
    get('profile').addEventListener('click',()=>{
      get('resume-sound').hidden=!this.pending;
      get('past-count').textContent=this.count;
    });
    this.open();
  }

  get count(){return this.archive.history.length+' / '+CAPACITY;}
  get full(){return this.archive.history.length>=CAPACITY;}
  // Never require a deletion, working storage, or a mic to enter the tower.
  get canDefer(){return this.full || !this.archive.owner || this.failed || !this.archive.db;}

  open() {
    if(!this.pending || this.sheet.open) return;
    this.play.controls.clearPreview();
    this.targets=candidates(this.play.blocks,this.archive.history,this.archive.activity,PLAYER_SLOT);
    this.sounds=incoming(this.play.blocks,this.archive.recent,this.archive.history);
    this.targetIndex=this.soundIndex=0;
    get('visit-no').textContent=this.archive.owner ? 'Visit '+pad(this.archive.round+1) : 'Guest';
    this.chooseBlock(0);
    this.chooseSound(0);
    this.sheet.showModal();
  }

  refresh(message='') {
    const locked=!!(this.mic || this.busy);
    get('visit-archive').textContent='Archive '+this.count;
    get('visit-status').textContent=message || (this.full ? 'Archive full. Choose one to clear.' :
      this.archive.owner ? 'Record up to 15s or use this sound.' : 'Preview only. Changes are temporary.');
    get('visit-pick').hidden=get('visit-actions').hidden=!!this.mic;
    get('visit-later').hidden=!!this.mic || !this.canDefer;
    get('visit-live').hidden=!this.mic;
    get('visit-mic').hidden=this.full;
    get('visit-add').textContent=this.full ? 'Make room' : 'Add sound';
    for(const el of this.sheet.querySelectorAll('button')) {
      if(!el.closest('#visit-live')) el.disabled=locked;
    }
    if (!this.full && !this.sound?.local) get('visit-add').disabled=true;
    get('visit-play').disabled=locked || !this.sound?.local;
  }

  chooseBlock(step) {
    this.stop();
    this.targetIndex=(this.targetIndex+step)%this.targets.length;
    this.block=this.targets[this.targetIndex];
    get('visit-block').textContent='Block '+pad(this.block.id+1);
    get('outgoing-title').textContent=titleOf(sources(this.block));
    if(this.sound && sources(this.block).some(l=>sourceKey(l)===sourceKey(this.sound))) this.chooseSound(1);
  }

  async chooseSound(step) {
    this.stop();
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
      if (!this.mic) this.refresh();
    } catch {
      if(this.sound===sound) {
        this.failed=true;
        if (!this.mic) this.refresh('Try another sound.');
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

  cancelMic() {
    if(!this.mic) return;
    this.mic.stop(true);
    this.mic=null;
    clearInterval(this.clock);
    this.audio.quietTower(false);
    this.refresh();
  }

  async record() {
    if(this.mic || this.full) return;
    this.stop();
    this.audio.unlock();
    this.audio.quietTower(true);
    const mic=this.mic=new Microphone();
    get('visit-stop').disabled=true;
    get('visit-clock').textContent='Allow mic access';
    this.refresh('Tap stop to add your voice.');
    try {
      const blob=await mic.capture(()=>{
        const start=performance.now();
        get('visit-stop').disabled=false;
        const tick=()=>{get('visit-clock').textContent=pad(Math.max(0,MAX_AUDIO_SECONDS-Math.floor((performance.now()-start)/1000)))+'s';};
        tick();
        this.clock=setInterval(tick,200);
      });
      if(!blob || mic!==this.mic) return;
      clearInterval(this.clock);
      get('visit-stop').disabled=true;
      get('visit-clock').textContent='Processing';
      const take=await this.audio.decodeTake(blob);
      if(mic!==this.mic) return;
      this.cancelMic();
      this.sound=this.archive.capture(this.block,{...take,label:'Voice',color:VOICE_COLOR});
      get('incoming-title').textContent='Voice';
      drawWave(take.local);
      await this.add(this.sound);
    } catch (error) {
      if(mic!==this.mic) return;
      this.cancelMic();
      this.refresh(error.name==='NotAllowedError' ? 'Mic blocked. Pick a city sound.' : 'No audio. Try again or use this sound.');
    }
  }

  async add(sound) {
    if(this.busy || this.full || !sound.local || !this.pending) return;
    this.stop();
    this.audio.unlock();
    this.busy=true;
    this.refresh('Adding sound…');
    try {
      await this.archive.write(this.play,false,{block:this.block,next:[sound],arrival:true});
    } catch(error) {
      this.busy=false;
      this.failed=true;
      this.refresh(error.message.includes('tab') ? error.message : 'Not saved. Check storage and retry.');
      return;
    }
    this.pending=this.busy=false;
    this.sheet.close();
    this.play.focus=this.block;
    this.play.activate(this.block);
    this.play.controls.notice('Added · '+labelOf(sound));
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
    const block=this.play.blocks[entry.block];
    const remaining=this.archive.history.filter(h=>h!==entry);
    const drops=unusedTakes(entry,this.play.blocks.map(sources),remaining,this.archive.saved,this.archive.carrier);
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
        await this.archive.write(this.play,false,clear?{remove:entry}:{block,next:entry.layers,remove:entry});
        this.confirm.close();
        if(this.sheet.open) {
          this.list.close();
          if(!clear) {
            this.sheet.close();
            this.open();
          }
        } else if(this.cleanup) this.list.close();
        else this.drawArchive(clear?'Cleared · '+this.count:'Restored · '+this.count);
        this.play.controls.refresh();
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
