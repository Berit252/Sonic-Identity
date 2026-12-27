import { currentListener } from './account.js';
import { snapshot } from './archive.js';
import { VOICE_COLOR } from './layers.js';

const get = id => document.getElementById(id);
const paint = () => new Promise(resolve => requestAnimationFrame(()=>requestAnimationFrame(resolve)));

function bindRecordings(play, enter) {
  const {stage:{archive},audio,controls} = play;
  const panel = get('account');
  const collection = get('collection');
  const list = get('take-list');
  let playing, serial = 0;
  function stop() {
    serial++;
    playing?.setAttribute('aria-pressed','false');
    if (playing) playing.firstElementChild.textContent='▷';
    playing=null;
    audio.stopPreview();
  }
  function row(take) {
    const item = document.createElement('div');
    const listen = document.createElement('button');
    listen.type='button';
    const icon=document.createElement('span');
    icon.textContent='▷';
    const date = new Date(take.at);
    const pad = n=>String(n).padStart(2,'0');
    const stamp = pad(date.getMonth()+1)+'/'+pad(date.getDate())+' '+pad(date.getHours())+':'+pad(date.getMinutes());
    listen.append(icon,stamp+' · '+Math.ceil(take.seconds)+'s');
    listen.setAttribute('aria-pressed','false');
    listen.setAttribute('aria-label','Play recording '+stamp);
    const add = document.createElement('button');
    add.type='button';
    add.dataset.add=take.id;
    add.setAttribute('aria-label','Mix into selected block');
    add.textContent='Mix';
    add.hidden=!play.focus;
    item.append(listen,add);
    listen.onclick = async () => {
      const same = playing===listen;
      stop();
      if (same) return;
      const id=serial;
      audio.unlock();
      playing=listen;
      icon.textContent='Ⅱ';
      playing.setAttribute('aria-pressed','true');
      try {
        const buffer=await audio.load({takeId:take.id});
        if (serial===id) audio.audition(buffer,stop);
      } catch {
        if (serial===id) {stop(); icon.textContent='!';}
      }
    };
    add.onclick = () => {
      stop();
      panel.close();
      controls.attach(play.focus,{takeId:take.id,label:'Voice',color:VOICE_COLOR});
    };
    return item;
  }
  get('profile').addEventListener('click',()=>{
    collection.hidden=!!archive.owner && currentListener()?.salt!==archive.owner;
    if (collection.hidden) return;
    controls.clearPreview();
    get('revisit').hidden=!archive.saved;
    get('recordings').hidden=!archive.takes.length;
    get('take-count').textContent=archive.takes.length;
    list.replaceChildren(...archive.takes.map(row));
  });
  panel.addEventListener('close',()=>{
    stop();
    collection.hidden=true;
    get('recordings').open=false;
  });
  document.addEventListener('visibilitychange',()=>{if(document.hidden && playing) stop();});
  get('revisit').onclick=()=>{
    panel.close();
    enter(false);
  };
}

export function bindPalace(play) {
  const { stage, audio, controls } = play;
  const archive = stage.archive;
  const dialog = get('confirm-save');
  const save = get('save');
  const loading = get('crossing');
  const progress = async value => {
    get('progress-label').textContent=value < 25 ? 'Saving' : 'Building palace';
    get('percent').textContent=value+'%';
    get('progress').value=value;
    await paint();
  };
  const exit = () => {
    stage.journey?.dispose();
    stage.journey=null;
    loading.hidden=true;
    play.suspended=false;
    document.body.classList.remove('exploring');
    stage.canvas.removeAttribute('aria-hidden');
    stage.lastNow=0;
    stage.resize();
    controls.tiles.measure();
    controls.refresh();
    save.focus({preventScroll:true});
  };

  async function enter(write, preview = false) {
    if (play.suspended || controls.busy || play.drag || controls.tiles.drag) return;
    audio.unlock();
    controls.clearPreview();
    play.cancel();
    for (const b of [...play.voices]) play.stopVoice(b,true);
    play.suspended=true;
    stage.canvas.setAttribute('aria-hidden','true');
    document.body.classList.add('exploring');
    loading.hidden=false;
    let saved = preview ? snapshot(play) : archive.saved;
    let saving=write;
    try {
      const painting=progress(write?8:25);
      if (write) {
        saved = await archive.write(play,true);
        saving=false;
      }
      await painting;
      await progress(28);
      const { Palace }=await import('./palace.js');
      const journey=stage.journey=new Palace(play,saved,exit);
      await journey.build(progress);
      loading.hidden=true;
      journey.enter();
    } catch (error) {
      console.warn('Palace unavailable',error);
      exit();
      if (saving) {
        get('save-detail').textContent=currentListener() ? 'Check storage and try again' : 'Sign in to save';
        dialog.showModal();
      } else controls.notice('Unable to open palace');
    }
  }

  save.onclick=()=>{
    if (controls.busy || play.drag || controls.tiles.drag || play.suspended) return;
    get('save-prompt').textContent=archive.owner ? 'Save and build a palace?' : 'Preview the palace?';
    get('save-detail').textContent=!archive.owner ? 'Guest progress is temporary' :
      archive.saved ? 'This replaces your saved palace' : 'Save on this device';
    dialog.showModal();
  };
  dialog.addEventListener('keydown',e=>e.stopPropagation());
  get('save-cancel').onclick=()=>dialog.close();
  get('save-confirm').onclick=()=>{
    dialog.close();
    enter(!!archive.owner,!archive.owner);
  };
  bindRecordings(play,enter);
}
