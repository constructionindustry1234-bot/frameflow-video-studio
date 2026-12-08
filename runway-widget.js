import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

const db = createClient(
  'https://zkxceffsujxagunnuzga.supabase.co',
  'sb_publishable_bSGg_HseGGF28EaO524GGw_RNPZzH6B',
);
const $ = (selector) => document.querySelector(selector);
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const defaultPrompt = 'Vertical 9:16 photorealistic construction explainer, an original shot at a sandy foundation site. Open on a close view of loose sand, then reveal a deep foundation pile in a clean educational cutaway, showing a steel reinforcement cage and concrete transferring a building load into firmer ground. Smooth camera pullback, bright natural daylight, realistic machinery at a safe distance, crisp detail, no logos, no captions, no watermark. Create a new scene; do not recreate the source video.';

const style = document.createElement('style');
style.textContent = `
#runway-widget{margin:0 0 16px;padding:16px;border:1px solid #3b3650;border-radius:12px;background:linear-gradient(145deg,#211e2a,#191a22)}
#runway-widget h3{margin:0 0 5px;font-size:14px}#runway-widget p{margin:0 0 12px;color:#aaa8b7;font-size:11px}
#runway-widget select,#runway-widget textarea{width:100%;margin:0 0 9px;padding:10px;border:1px solid #393945;border-radius:8px;background:#101116;color:#f6f5f2;font:12px/1.45 inherit}
#runway-widget textarea{min-height:110px;resize:vertical}#runway-widget .runway-check{display:flex;gap:8px;align-items:flex-start;color:#d8d4e4;font-size:11px;line-height:1.4;margin:5px 0 11px}#runway-widget input{accent-color:#b9a5ff;margin:2px 0 0}
#runway-widget button{border:0;border-radius:8px;background:#b9a5ff;color:#171321;font-weight:700;font-size:12px;padding:9px 12px;cursor:pointer}#runway-widget button:disabled{opacity:.55;cursor:wait}
#runway-widget .runway-message{min-height:18px;margin:8px 0 0;color:#b9a5ff;font-size:11px}#runway-widget .runway-job{padding:10px 0;border-top:1px solid #353541;font-size:11px}#runway-widget .runway-job strong{display:block;font-size:12px}#runway-widget progress{width:100%;height:6px;accent-color:#b9a5ff}#runway-widget .runway-error{color:#ff9b9b}#runway-widget video{width:100%;max-height:220px;background:#08090c;border-radius:8px;margin-top:8px}#runway-widget a{color:#cbbcff}
`;
document.head.append(style);

function mount() {
  const host = document.querySelector('.grid .card:nth-child(2)');
  if (!host || $('#runway-widget')) return;
  const widget = document.createElement('section');
  widget.id = 'runway-widget';
  widget.innerHTML = `
    <h3>Özgün kısa video üret</h3>
    <p>Runway Gen-4.5 · 5 saniye · dikey 9:16. Referans klip otomatik gönderilmez; yeni sahne promptuna göre üretilir.</p>
    <form id="runway-form">
      <select id="runway-source" required aria-label="Kaynak video"><option value="">Önce referans videosu yükle</option></select>
      <textarea id="runway-prompt" minlength="20" maxlength="1000" required aria-label="Video açıklaması"></textarea>
      <label class="runway-check"><input id="runway-cost" type="checkbox" required><span>Her gönderim Runway hesabımda ücretli kredi tüketebilir; üretimi başlatmayı onaylıyorum.</span></label>
      <button id="runway-submit" type="submit">5 saniyelik taslak üret</button>
      <div class="runway-message" id="runway-message" aria-live="polite"></div>
    </form>
    <div id="runway-jobs"></div>`;
  host.prepend(widget);
  $('#runway-prompt').value = defaultPrompt;
  $('#runway-form').addEventListener('submit', startGeneration);
}

async function refreshWidget() {
  mount();
  const widget = $('#runway-widget');
  if (!widget) return;
  const { data: { user } } = await db.auth.getUser();
  widget.hidden = !user;
  if (!user) return;

  const { data: videos, error: videosError } = await db.from('videos').select('name,storage_path').order('created_at', { ascending: false });
  const select = $('#runway-source');
  const oldValue = select.value;
  select.innerHTML = '<option value="">Referans videosu seç</option>' + (videos || []).map((video) => `<option value="${escapeHtml(video.storage_path)}">${escapeHtml(video.name)}</option>`).join('');
  if ((videos || []).some((v) => v.storage_path === oldValue)) select.value = oldValue;
  if (videosError) $('#runway-message').textContent = 'Video listesi alınamadı: ' + videosError.message;

  const { data: jobs, error } = await db.from('generation_jobs').select('*').order('created_at', { ascending: false }).limit(10);
  if (error) {
    $('#runway-jobs').innerHTML = '<div class="runway-job runway-error">Üretim tablosu kurulmamış. Supabase kurulum adımı gerekiyor.</div>';
    return;
  }
  for (const job of (jobs || []).filter((item) => ['queued', 'running'].includes(item.status))) {
    await db.functions.invoke('runway-sync', { body: { job_id: job.id } }).catch(() => {});
  }
  const cards = await Promise.all((jobs || []).map(async (job) => {
    let media = '';
    if (job.result_storage_path) {
      const { data } = await db.storage.from('frameflow-videos').createSignedUrl(job.result_storage_path, 1800);
      if (data?.signedUrl) media = `<video controls preload="metadata" src="${escapeHtml(data.signedUrl)}"></video><a href="${escapeHtml(data.signedUrl)}" download="frameflow-${job.id}.mp4">Videoyu indir</a>`;
    }
    const errorText = job.error_message ? `<div class="runway-error">${escapeHtml(job.error_message)}</div>` : '';
    return `<div class="runway-job"><strong>${escapeHtml(job.stage)}</strong><progress max="100" value="${Number(job.progress) || 0}"></progress><div>${Number(job.progress) || 0}% · ${new Date(job.created_at).toLocaleString('tr-TR')}</div>${errorText}${media}</div>`;
  }));
  $('#runway-jobs').innerHTML = cards.join('');
}

async function startGeneration(event) {
  event.preventDefault();
  const button = $('#runway-submit');
  const message = $('#runway-message');
  if (!$('#runway-cost').checked) { message.textContent = 'Üretim maliyetini onaylamalısın.'; return; }
  button.disabled = true;
  message.textContent = 'Üretim işi başlatılıyor…';
  try {
    const { data, error } = await db.functions.invoke('runway-start', {
      body: {
        prompt: $('#runway-prompt').value.trim(),
        source_path: $('#runway-source').value,
        cost_confirmed: $('#runway-cost').checked,
      },
    });
    if (error) throw error;
    if (data?.error) throw new Error(data.error);
    message.textContent = 'İş kuyruğa alındı. Durum otomatik güncellenecek.';
    await refreshWidget();
  } catch (error) {
    message.textContent = error?.message || 'Üretim başlatılamadı. Supabase kurulumu ve Runway anahtarını kontrol et.';
  } finally {
    button.disabled = false;
  }
}

const boot = () => { mount(); refreshWidget(); };
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true }); else boot();
db.auth.onAuthStateChange(() => refreshWidget());
setInterval(refreshWidget, 12000);
