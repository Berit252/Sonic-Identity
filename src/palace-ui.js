import { currentListener } from './account.js';
import { snapshot } from './archive.js';
import { Carrier } from './carrier.js';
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
    get('view-carrier').hidden=!archive.carrier;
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
    enter();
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

  // Prior palace saves remain accessible from the player's collection.
  // New saves move the meshes already on the game canvas.
  function prepare() {
    if (play.suspended || controls.busy || play.drag || controls.tiles.drag) return false;
    audio.unlock();
    controls.clearPreview();
    play.cancel();
    for (const b of [...play.voices]) play.stopVoice(b,true);
    play.suspended=true;
    return true;
  }

  async function enter() {
    if (!prepare()) return;
    stage.canvas.setAttribute('aria-hidden','true');
    document.body.classList.add('exploring');
    loading.hidden=false;
    try {
      await progress(28);
      const { Palace }=await import('./palace.js');
      const journey=stage.journey=new Palace(play,archive.saved,exit);
      await journey.build(progress);
      loading.hidden=true;
      journey.enter();
    } catch (error) {
      console.warn('Palace unavailable',error);
      exit();
      controls.notice('Unable to open palace');
    }
  }

  async function assemble(revisit=false) {
    if(!prepare()) return;
    let saving=!revisit && !!archive.owner;
    try {
      const source=revisit ? archive.carrier : saving ?
        await archive.write(play,false,{assemble:true}) : snapshot(play);
      saving=false;
      const carrier=new Carrier(play,source);
      await carrier.enter(revisit);
    } catch(error) {
      console.warn('Carrier unavailable',error);
      exit();
      if(saving) {
        get('save-detail').textContent=!currentListener() ? 'Sign in to save' :
          error.message.includes('tab') ? error.message : 'Check storage and try again';
        dialog.showModal();
      } else controls.notice('Unable to assemble');
    }
  }

  save.onclick=()=>{
    if (controls.busy || play.drag || controls.tiles.drag || play.suspended) return;
    get('save-prompt').textContent=archive.owner ? 'Save and assemble?' : 'Preview the carrier?';
    get('save-detail').textContent=!archive.owner ? 'Guest progress is temporary' :
      archive.carrier ? 'Replace your saved carrier' : 'Keep your tower and sounds';
    dialog.showModal();
  };
  dialog.addEventListener('keydown',e=>e.stopPropagation());
  get('save-cancel').onclick=()=>dialog.close();
  get('save-confirm').onclick=()=>{
    dialog.close();
    assemble();
  };
  get('view-carrier').onclick=()=>{
    get('account').close();
    assemble(true);
  };
  bindRecordings(play,enter);
}
