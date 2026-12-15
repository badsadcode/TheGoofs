// Parameter panel, generated from the schema. No framework, just DOM.
import { GROUPS } from './schema.js';

export class ParamPanel {
  constructor(root, { onChange, onRollGroup }) {
    this.root = root;
    this.onChange = onChange;
    this.onRollGroup = onRollGroup;
    this.locked = new Set();
    this.rows = new Map(); // key -> { p, el, set(v) }
    this.render();
  }

  render() {
    this.root.innerHTML = '';
    for (const g of GROUPS) {
      const det = document.createElement('details');
      det.className = 'group';
      det.open = !!g.open;
      const sum = document.createElement('summary');
      sum.innerHTML = `<span class="grow">${g.label}</span>`;
      if (g.id !== 'general') {
        const roll = document.createElement('button');
        roll.textContent = '🎲';
        roll.title = `Re-roll only "${g.label}"`;
        roll.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); this.onRollGroup(g.id); });
        sum.appendChild(roll);
      }
      det.appendChild(sum);
      const box = document.createElement('div');
      box.className = 'params';
      for (const p of g.params) if (!p.hidden) box.appendChild(this.row(p));
      det.appendChild(box);
      this.root.appendChild(det);
    }
  }

  row(p) {
    const el = document.createElement('div');
    el.className = 'param';
    const lbl = document.createElement('span');
    lbl.className = 'lbl';
    lbl.textContent = p.label;
    lbl.title = `${p.key} — click to lock/unlock from random rolls`;
    lbl.addEventListener('click', () => {
      if (this.locked.has(p.key)) this.locked.delete(p.key); else this.locked.add(p.key);
      el.classList.toggle('locked', this.locked.has(p.key));
    });
    el.appendChild(lbl);
    const emit = (v) => this.onChange(p.key, v);
    let set;

    if (p.type === 'number') {
      const range = document.createElement('input');
      range.type = 'range';
      range.min = p.min; range.max = p.max; range.step = p.step;
      const num = document.createElement('input');
      num.type = 'number';
      num.step = p.step;
      // NOTE: deliberately no min/max on the number box. Happy accidents welcome.
      const stretch = (v) => {
        if (v < Number(range.min)) range.min = v;
        if (v > Number(range.max)) range.max = v;
        num.classList.toggle('oob', v < p.min || v > p.max);
      };
      set = (v) => { stretch(v); range.value = v; num.value = +Number(v).toFixed(4); };
      range.addEventListener('input', () => { const v = Number(range.value); num.value = v; num.classList.toggle('oob', v < p.min || v > p.max); emit(v); });
      num.addEventListener('input', () => {
        const v = Number(num.value);
        if (num.value === '' || !Number.isFinite(v)) return;
        stretch(v); range.value = v; emit(v);
      });
      // Scroll-wheel nudging on the number box, shift = x10
      num.addEventListener('wheel', (e) => {
        if (document.activeElement !== num) return;
        e.preventDefault();
        const v = Number(num.value) + (e.deltaY < 0 ? 1 : -1) * p.step * (e.shiftKey ? 10 : 1);
        set(+v.toFixed(4)); emit(+v.toFixed(4));
      }, { passive: false });
      el.append(range, num);
    } else if (p.type === 'select') {
      el.classList.add('wide');
      const s = document.createElement('select');
      for (const o of p.opts) { const op = document.createElement('option'); op.value = o; op.textContent = o; s.appendChild(op); }
      s.addEventListener('change', () => emit(s.value));
      set = (v) => { s.value = v; };
      el.appendChild(s);
    } else if (p.type === 'color') {
      el.classList.add('wide');
      const c = document.createElement('input');
      c.type = 'color';
      c.addEventListener('input', () => emit(c.value));
      set = (v) => { c.value = v; };
      el.appendChild(c);
    } else if (p.type === 'bool') {
      el.classList.add('wide');
      const c = document.createElement('input');
      c.type = 'checkbox';
      c.addEventListener('change', () => emit(c.checked));
      set = (v) => { c.checked = !!v; };
      el.appendChild(c);
    }
    this.rows.set(p.key, { p, el, set });
    return el;
  }

  setValues(params) {
    for (const [key, r] of this.rows) if (key in params) r.set(params[key]);
  }
}
