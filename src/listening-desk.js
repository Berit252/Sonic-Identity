import { ListeningTiles } from './listening-tiles.js';
import { nextLayers, NEWEST, PREVIOUS, baseColor, VOICE_COLOR, PRESETS } from './layers.js';
import { Microphone } from './microphone.js';
import { MAX_AUDIO_SECONDS } from './audio-analysis.js';
import { soundY } from './mobile-layout.js';
import { playbackAt } from './field-audio.js';
import { canStore, displacedVoice } from './rotation.js';
import { enchant, matches, showEnchantment } from './enchantment.js';

const element = (id) => document.getElementById(id);
const number = (b) => String(b.id + 1).padStart(2, '0');
const percent = (n) => Math.round(n * 100) + '%';

export class ListeningDesk {
  constructor(play) {
    this.play = play;
    this.audio = play.audio;
    this.record = element('record');
    this.save = element('save');
    this.resetButton = element('reset');
    this.profile = element('profile');
    this.cue = element('cue');
    this.resetButton.addEventListener('click', () => {
      if (this.busy || this.tiles.drag || this.play.drag) return;
      this.play.reset();
      this.notice('Tower reset');
    });
    this.bindGuide();
    this.question = element('question');
    this.refreshButton = element('refresh');
    this.cancelButton = element('cancel');
    this.mix = document.querySelector('.mix');
    this.mix.style.setProperty('--part', percent(PREVIOUS));
    this.tiles = new ListeningTiles(this);
    this.refreshButton.addEventListener('click', () => {
      if (this.busy || this.tiles.drag || this.play.drag) return;
      this.clearPreview();
      this.tiles.deal();
      this.notice('Six new sounds');
    });
    this.record.addEventListener('click', () => {
      if (this.busy?.mic) {
        this.record.disabled = true;
        this.busy.mic.stop();
      } else if (!this.busy && !this.tiles.drag && !this.play.drag) this.capture();
    });
    this.cancelButton.addEventListener('click', () => this.cancel());
    window.addEventListener('pagehide', () => this.cancel());
    this.refresh();
  }

  bindGuide() {
    const toggle = element('help-toggle');
    const panel = element('how-to-play');
    const shade = element('help-shade');
    const help = toggle.parentElement;
    const show = (open) => {
      panel.hidden = !open;
      shade.hidden = !open;
      this.profile.inert = open;
      if (open) {
        this.play.cancel();
        this.tiles.cancel();
      }
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Close instructions' : 'How to play');
      if (open) panel.scrollTop = 0;
    };
    toggle.addEventListener('click', () => show(panel.hidden));
    const dismiss = (event) => {
      if (!panel.hidden && !help.contains(event.target)) show(false);
    };
    shade.addEventListener('click', dismiss);
    document.addEventListener('focusin', dismiss);
    // Consume Escape before the tower's reset handler when the guide is open.
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || panel.hidden) return;
      event.preventDefault();
      event.stopPropagation();
      show(false);
      toggle.focus({ preventScroll: true });
    });
  }

  refresh() {
    const block = this.play.focus;
    this.lastFocus = block;
    const layers = block?.layers;
    const tile = this.current;
    const active = !!this.busy;
    this.refreshButton.hidden = this.resetButton.hidden = active;
    this.profile.disabled = active;
    this.save.disabled = active;
    element('help-toggle').disabled = active;
    this.cancelButton.hidden = !active;
    this.record.classList.toggle('live', !!this.busy?.started);
    this.record.disabled = active && !this.busy.started;
    this.record.setAttribute('aria-label', this.busy?.started ? 'Stop and add recording' : 'Record');
    element('timer').textContent = this.busy?.started ? (this.busy.left ?? MAX_AUDIO_SECONDS) + 's' : '';
    for (const item of this.tiles.items) {
      item.button.disabled = active || !item.take;
      if (item.button.classList.contains('unavailable')) continue;
      item.button.setAttribute('aria-pressed', String(item === tile));
      item.button.setAttribute('aria-label', (item === tile ? 'Cancel ' : 'Preview ') + item.preset.label);
    }
    const colors = tile ? nextLayers(block ?? {}, tile.take) : layers;
    this.mix.hidden = colors?.length===1;
    this.mix.style.setProperty('--prev', colors?.[0].color ?? baseColor(block));
    this.mix.style.setProperty('--next', colors?.at(-1).color ?? PRESETS[0].color);
    element('previous').textContent = percent(PREVIOUS) + ' Previous';
    element('newest').textContent = percent(NEWEST) + ' New';
    let status = '';
    if (block)
      status =
        'Block ' +
        number(block) +
        (layers ? ' · ' + layers.map(l=>l.label).join(' + ') : ' selected.');
    if (tile) status = tile.preset.label + ' selected.';
    if (this.busy) status = this.busy.message;
    element('status').textContent = this.message || status;
    element('feedback').textContent = this.message || (active && !this.busy.started ? status : '');
    this.updateCue();
  }

  updateCue() {
    const { drag, target, focus, hover, stage } = this.play;
    let text = focus ? '' : 'Tap a block';
    if (this.busy) text = this.busy.started ? 'Tap to stop' : this.busy.message;
    else if (this.tiles.drag?.moved || drag?.mix) {
      const file = (this.tiles.drag?.tile ?? this.current)?.preset.file;
      text = hover ? (matches(hover, file) ? 'Transform' : 'Mix · ' + number(hover)) : 'Drop to mix';
    }
    else if (drag?.pulled) {
      if (target?.block) text = 'Swap · ' + number(target.block);
      else if (target?.slot) text = target.top ? 'Stack on top' : 'Return to slot';
      else {
        const effect = playbackAt(drag.p.x, soundY(drag.p.y, stage.height, stage.phone));
        text = effect.mode === 'repeat' ? 'Loop · ' + Math.round(1000 * effect.seconds) + ' ms'
          : effect.mode === 'reverse' ? 'Reverse' : 'Keep playing';
      }
    } else if (this.current) text = this.hasMatch ? 'Tap lit block' : this.current.preset.label + ' · Tap to mix';
    else if (this.message) text = this.message;
    if (this.cue.textContent !== text) this.cue.textContent = text;
  }

  notice(message) {
    clearTimeout(this.timer);
    this.message = message;
    this.refresh();
    if (message) this.timer = setTimeout(() => this.notice(''), 3600);
  }

  beforePick(b) {
    if (this.busy || this.tiles.drag) return true;
    if (this.current) {
      if (b) this.attach(b, this.current.take);
      else this.clearPreview();
      return true;
    }
    this.notice('');
    return false;
  }

  clearPreview() {
    this.current = null;
    this.audio.stopPreview();
    this.notice('');
  }

  preview(tile) {
    const same = this.current === tile;
    this.clearPreview();
    if (same) return;
    this.current = tile;
    this.hasMatch = this.play.blocks.some(b => matches(b, tile.preset.file));
    tile.start = this.audio.ctx.currentTime;
    this.audio.audition(tile.take.local, () => this.refresh());
    this.refresh();
  }

  attach(block, take) {
    if (this.busy) return;
    if (!this.makeRoom(block)) return;
    this.audio.unlock();
    this.clearPreview();
    this.play.install(block, take);
    const result = enchant(block, take.file);
    if (result === 'transformed') showEnchantment(block, !this.play.reduced);
    const messages = { first: 'Enchant · 1/2', transformed: 'Transformed', matched: 'Tile matched' };
    this.notice(messages[result] ?? '');
    this.play.stage.archive.write(this.play).catch(() => this.notice('Changes not saved'));
  }

  makeRoom(block, checkOnly=false) {
    const { archive }=this.play.stage;
    const old=displacedVoice(block,this.play.blocks,archive.history);
    if (!old) return true;
    if (!canStore(archive.history, old.layers)) {
      this.clearPreview();
      this.play.visit.openArchive(true);
      return false;
    }
    if (!checkOnly) archive.history.unshift(old);
    return true;
  }

  cancel() {
    if (!this.busy && !this.current && !this.tiles.drag) return false;
    this.busy?.mic?.stop(true);
    this.busy = null;
    this.tiles.cancel();
    this.audio.quietTower(false);
    this.clearPreview();
    return true;
  }

  async capture() {
    const block = this.play.focus;
    this.clearPreview();
    if (!block) return this.notice('Pick a block first');
    if (!this.makeRoom(block,true)) return;
    this.audio.unlock();
    const job = (this.busy = { mic: new Microphone(), message: 'Allow mic access' });
    this.audio.quietTower(true);
    this.refresh();
    try {
      const blob = await job.mic.capture(() => {
        job.started = performance.now();
        this.refresh();
      });
      if (this.busy !== job || !blob) return;
      this.record.disabled = true;
      job.message = 'Mixing…';
      job.started = null;
      this.refresh();
      const take = await this.audio.decodeTake(blob);
      if (this.busy !== job) return;
      const archive = this.play.stage.archive;
      if (!this.makeRoom(block)) return;
      this.play.install(block, archive.capture(block, { ...take, color: VOICE_COLOR, label: 'Voice' }));
      try {
        await archive.write(this.play);
        this.notice(archive.owner ? 'Voice saved' : 'Guest session only');
      } catch {
        this.notice('Voice not saved');
      }
    } catch (error) {
      if (this.busy !== job) return;
      if (error.name === 'NotAllowedError') this.notice('Mic blocked');
      else if (!window.isSecureContext) this.notice('Mic needs HTTPS');
      else if (job.mic.recorder) this.notice('No sound');
      else this.notice('No mic');
    } finally {
      if (this.busy === job) {
        this.busy = null;
        this.audio.quietTower(false);
        this.refresh();
      }
    }
  }

  update(dt, time) {
    if (this.lastFocus !== this.play.focus) this.refresh();
    if (this.play.stage.phone) this.updateCue();
    const job = this.busy;
    if (job?.started) {
      const left = Math.max(0, MAX_AUDIO_SECONDS - Math.floor((performance.now() - job.started) / 1000));
      if (job.left !== left) {
        job.left = left;
        job.message = 'Recording · ' + left + 's left · Block ' + number(this.play.focus);
        this.refresh();
      }
    }
    this.tiles.update(dt, time);
  }
}
