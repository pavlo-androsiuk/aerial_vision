import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CAPTION_FONTS, CAPTION_PRESETS, CaptionStyle, captionStyleSchema } from '@vox/shared';
import { api } from '../lib/api';
import { Badge, Drawer, ErrorBox, Loading, PageHead, Toggle } from '../components/ui';

interface Preset {
  id: string;
  name: string;
  description: string;
  tier: string;
  enabled: boolean;
  builtIn: boolean;
  style: CaptionStyle;
}

/** CSS approximation of a caption style (the exact render is done by libass on the server). */
export function CaptionPreview({ style, words = ['Twoje', 'napisy', 'karaoke'] }: { style: CaptionStyle; words?: string[] }) {
  const scale = 0.32;
  const shadow = [
    style.outlineWidth > 0 ? `0 0 ${style.outlineWidth * scale * 1.5}px ${style.outlineColor}` : '',
    style.shadowOpacity > 0 ? `${style.shadowDepth * scale}px ${style.shadowDepth * scale}px ${style.shadowBlur * scale}px ${style.shadowColor}${Math.round(style.shadowOpacity * 255).toString(16).padStart(2, '0')}` : '',
  ].filter(Boolean).join(', ');
  return (
    <div className="caption-preview">
      <div
        style={{
          fontFamily: `'${style.fontFamily}', sans-serif`,
          fontWeight: style.fontWeight,
          fontSize: style.fontSize * scale,
          letterSpacing: style.letterSpacing * scale,
          textTransform: style.uppercase ? 'uppercase' : 'none',
          color: style.textColor,
          textShadow: shadow || undefined,
          WebkitTextStroke: style.outlineWidth > 0 ? `${Math.max(0.5, style.outlineWidth * scale * 0.4)}px ${style.outlineColor}` : undefined,
          background: style.backgroundColor ? `${style.backgroundColor}${Math.round(style.backgroundOpacity * 255).toString(16).padStart(2, '0')}` : undefined,
          padding: style.backgroundColor ? '4px 10px' : 0,
          borderRadius: 6,
        }}
      >
        {words.map((w, i) => {
          const active = i === 1;
          return (
            <span
              key={w}
              style={{
                color: active && (style.activeEffects.includes('color') || style.activeEffects.includes('box')) ? style.activeColor : i === 2 && style.keywordColor ? style.keywordColor : undefined,
                opacity: active ? 1 : style.inactiveOpacity,
                background: active && style.activeEffects.includes('box') ? style.activeBoxColor : undefined,
                textDecoration: active && style.activeEffects.includes('underline') ? 'underline' : undefined,
                display: 'inline-block',
                transform: active && style.activeEffects.includes('scale') ? `scale(${style.activeScale})` : undefined,
                padding: active && style.activeEffects.includes('box') ? '0 4px' : undefined,
                margin: '0 3px',
              }}
            >
              {w}
            </span>
          );
        })}
      </div>
    </div>
  );
}

export function CaptionStylesPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['caption-styles'], queryFn: () => api<Preset[]>('/admin/caption-styles') });
  const [editing, setEditing] = useState<Preset | null>(null);
  const save = useMutation({
    mutationFn: (p: Preset) => api(`/admin/caption-styles/${p.id}`, { method: 'PUT', body: { name: p.name, description: p.description, tier: p.tier, enabled: p.enabled, style: p.style } }),
    onSuccess: () => {
      setEditing(null);
      void qc.invalidateQueries({ queryKey: ['caption-styles'] });
    },
  });
  const remove = useMutation({ mutationFn: (id: string) => api(`/admin/caption-styles/${id}`, { method: 'DELETE' }), onSuccess: () => qc.invalidateQueries({ queryKey: ['caption-styles'] }) });

  return (
    <>
      <PageHead
        title="Caption styles"
        sub="Karaoke caption presets offered in the app. Every change is validated so the renderer always receives a valid style."
        actions={
          <button
            className="btn btn-primary"
            onClick={() => setEditing({ id: `custom-${Date.now().toString(36)}`, name: 'New style', description: '', tier: 'pro', enabled: false, builtIn: false, style: CAPTION_PRESETS[0]!.style })}
          >
            New style
          </button>
        }
      />
      <ErrorBox error={remove.error} />
      {q.isLoading ? <Loading /> : <ErrorBox error={q.error} />}
      <div className="grid grid-4">
        {(q.data ?? []).map((p) => (
          <div key={p.id} className="card grid" style={{ padding: 12 }}>
            <CaptionPreview style={captionStyleSchema.parse(p.style)} />
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <strong>{p.name}</strong>
              <Toggle label={`Enable ${p.name}`} on={p.enabled} onChange={(enabled) => save.mutate({ ...p, enabled })} />
            </div>
            <div className="muted" style={{ fontSize: 12 }}>{p.description}</div>
            <div className="row">
              <Badge tone={p.tier === 'pro' ? 'violet' : undefined}>{p.tier}</Badge>
              {p.builtIn && <Badge>built-in</Badge>}
            </div>
            <div className="row">
              <button className="btn btn-sm" onClick={() => setEditing(p)}>Edit</button>
              {!p.builtIn && <button className="btn btn-sm btn-danger" onClick={() => confirm(`Delete ${p.name}?`) && remove.mutate(p.id)}>Delete</button>}
            </div>
          </div>
        ))}
      </div>
      <Drawer open={!!editing} onClose={() => setEditing(null)}>
        {editing && <StyleEditor preset={editing} onChange={setEditing} onSave={() => save.mutate(editing)} saving={save.isPending} error={save.error} />}
      </Drawer>
    </>
  );
}

function StyleEditor({ preset, onChange, onSave, saving, error }: { preset: Preset; onChange: (p: Preset) => void; onSave: () => void; saving: boolean; error: unknown }) {
  const s = preset.style;
  const set = <K extends keyof CaptionStyle>(k: K, v: CaptionStyle[K]) => onChange({ ...preset, style: { ...s, [k]: v } });
  const valid = captionStyleSchema.safeParse(s);
  const color = (k: 'textColor' | 'activeColor' | 'outlineColor' | 'shadowColor' | 'activeBoxColor', label: string) => (
    <label className="field">{label}<input type="color" value={s[k]} onChange={(e) => set(k, e.target.value.toUpperCase())} /></label>
  );
  const range = (k: keyof CaptionStyle, label: string, min: number, max: number, step: number) => (
    <label className="field">
      {label}: {String(s[k])}
      <input type="range" min={min} max={max} step={step} value={Number(s[k])} onChange={(e) => set(k, Number(e.target.value) as never)} />
    </label>
  );
  return (
    <div className="grid">
      <h1>{preset.builtIn ? 'Edit built-in style' : 'Edit style'}</h1>
      <CaptionPreview style={valid.success ? valid.data : s} />
      <div className="grid grid-2">
        <label className="field">Name<input value={preset.name} onChange={(e) => onChange({ ...preset, name: e.target.value })} /></label>
        <label className="field">Tier<select value={preset.tier} onChange={(e) => onChange({ ...preset, tier: e.target.value })}><option value="basic">basic (FREE)</option><option value="pro">pro</option></select></label>
      </div>
      <label className="field">Description<input value={preset.description} onChange={(e) => onChange({ ...preset, description: e.target.value })} /></label>
      <div className="grid grid-2">
        <label className="field">Font<select value={s.fontFamily} onChange={(e) => set('fontFamily', e.target.value as CaptionStyle['fontFamily'])}>{CAPTION_FONTS.map((f) => <option key={f}>{f}</option>)}</select></label>
        <label className="field">Weight<select value={s.fontWeight} onChange={(e) => set('fontWeight', Number(e.target.value) as CaptionStyle['fontWeight'])}>{[400, 500, 600, 700, 800, 900].map((w) => <option key={w}>{w}</option>)}</select></label>
        {range('fontSize', 'Size', 24, 180, 1)}
        {range('letterSpacing', 'Letter spacing', -4, 20, 0.5)}
        {color('textColor', 'Text')}
        {color('activeColor', 'Active word')}
        {color('activeBoxColor', 'Active word box')}
        {color('outlineColor', 'Outline')}
        {range('outlineWidth', 'Outline width', 0, 16, 0.5)}
        {color('shadowColor', 'Shadow')}
        {range('shadowDepth', 'Shadow depth', 0, 16, 0.5)}
        {range('shadowBlur', 'Shadow blur', 0, 20, 0.5)}
        {range('inactiveOpacity', 'Inactive word opacity', 0, 1, 0.05)}
        {range('activeScale', 'Active word scale', 1, 1.6, 0.01)}
        {range('positionY', 'Vertical position', 0.05, 0.95, 0.01)}
        {range('maxLines', 'Max lines', 1, 3, 1)}
        <label className="field">Display<select value={s.displayMode} onChange={(e) => set('displayMode', e.target.value as CaptionStyle['displayMode'])}><option value="phrase">Phrases</option><option value="single-word">Single word</option><option value="reveal">Reveal as spoken</option></select></label>
        <label className="field">Animation<select value={s.animation} onChange={(e) => set('animation', e.target.value as CaptionStyle['animation'])}>{['none', 'fade', 'pop', 'slide-up', 'bounce'].map((a) => <option key={a}>{a}</option>)}</select></label>
      </div>
      <div className="row">
        <label className="row"><input type="checkbox" checked={s.uppercase} onChange={(e) => set('uppercase', e.target.checked)} /> Uppercase</label>
        {(['color', 'scale', 'box', 'underline'] as const).map((fx) => (
          <label key={fx} className="row">
            <input type="checkbox" checked={s.activeEffects.includes(fx)} onChange={(e) => set('activeEffects', e.target.checked ? [...s.activeEffects, fx] : s.activeEffects.filter((x) => x !== fx))} /> {fx}
          </label>
        ))}
      </div>
      <div className="row">
        <span className="muted">Background band</span>
        <Toggle label="Background band" on={!!s.backgroundColor} onChange={(on) => onChange({ ...preset, style: { ...s, backgroundColor: on ? '#0B0B10' : null, backgroundOpacity: on ? 0.75 : 0 } })} />
        <span className="muted">Keyword highlight</span>
        <Toggle label="Keyword highlight" on={!!s.keywordColor} onChange={(on) => set('keywordColor', on ? '#A78BFA' : null)} />
      </div>
      {!valid.success && <div className="error-box">{valid.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}</div>}
      <ErrorBox error={error} />
      <button className="btn btn-primary" disabled={!valid.success || saving} onClick={onSave}>{saving ? 'Saving…' : 'Save style'}</button>
    </div>
  );
}
