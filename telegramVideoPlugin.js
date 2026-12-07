/**
 * Plugin adaptado de tg-video-news-poster (WordPress) para DiarioPH (Node.js + Express + SQLite).
 *
 * Funcionalidades:
 * - Scrapea canales públicos de Telegram (t.me/s/<canal>) y Bots (Bot API con token).
 * - Filtra estrictamente videos NO aptos para todo público, enlaces, incitación al juego/apuestas,
 *   pagos/cobros y plataformas prohibidas.
 * - Genera portada HD 1280x720 con gancho usando Python Pillow (bin/tg_cover_helper.py).
 * - Redacta título con gancho y nota estilo periodístico para la categoría "Entretenimiento y Curiosidades".
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const cheerio = require('cheerio');

const UPLOADS_DIR = path.join(__dirname, 'public', 'uploads');
const COVER_SCRIPT_PATH = path.join(__dirname, 'bin', 'tg_cover_helper.py');

const RECOMMENDED_CHANNELS = [
  {
    slug: 'UnDatoCurioso',
    label: 'Dato Curioso (@UnDatoCurioso)',
    description: 'Videos cortos sobre ciencia, historia y datos curiosos aptos todo público.'
  },
  {
    slug: 'SabiasQue',
    label: '¿Sabías que? (@SabiasQue)',
    description: 'Curiosidades visuales y videos breves virales.'
  },
  {
    slug: 'SabiasQueOficial',
    label: 'Sabías que? Oficial (@SabiasQueOficial)',
    description: 'Canal público alternativo de curiosidades.'
  },
  {
    slug: 'Curiosidades',
    label: 'Curiosidades (@Curiosidades)',
    description: 'Clips educativos y curiosidades del mundo.'
  }
];

const COVER_STYLES = [
  { id: 'viral_red', label: 'Rojo Viral (Impacto Diario)' },
  { id: 'curious_yellow', label: 'Amarillo Curioso (Sabías Que)' },
  { id: 'science_cyan', label: 'Cian Ciencia & Tech' },
  { id: 'neon_purple', label: 'Neón Entretenimiento' }
];

const TONE_OPTIONS = [
  { id: 'fun_curious', label: 'Divertido y Curioso (Entretenimiento)' },
  { id: 'news_viral', label: 'Periodístico de Impacto (Alto CTR)' },
  { id: 'social_hook', label: 'Gancho Ágil (Estilo Viral)' }
];

// Patrones de limpieza de líneas promocionales de Telegram
const SPAM_LINE_PATTERNS = [
  /^\s*(?:⭐️|⭐|💭|👨‍🔧|⚙️|📢|📣|🔔|👉|➜|➡️)?\s*(?:canal|únete|unete|nuestros canales|soporte|publicidad|comprar anuncios|contacto|suscríbete|suscribete|apoya el contenido|siguenos|síguenos)\b/iu,
  /^\s*(?:➜|➡️|👉)\s*/u,
  /t\.me\/(?:\+|addlist\/|s\/)/iu,
  /@[A-Za-z0-9_]+/iu,
  /^[•●━═─\-_★☆\s]{4,}$/u,
  /[•●]{2,}.*[━═─]{2,}/u,
  /(?:ˡᶦᵏᵉ|ˢᵃᵛᵉ|ˢʰᵃʳᵉ)/u,
  /^[\s🌟📥🔂👍❤️🔥⭐⚡🎬📺]+$/u,
  /➜\s*$/u,
  /https?:\/\/\S+/iu
];

// Listas estrictas de moderación (texto normalizado sin acentos)
const ADULT_UNSAFE_PATTERNS = [
  /\+\s*18\b/i,
  /\b18\s*\+/i,
  /\bnsfw\b/i,
  /\bxxx\b/i,
  /\bporno(?:grafia)?\b/i,
  /\bporn\b/i,
  /\berotic[oa]s?\b/i,
  /\bdesnud[oa]s?\b/i,
  /\bsexo\b/i,
  /\bsexual(?:es)?\b/i,
  /\bhentai\b/i,
  /\bgore\b/i,
  /\bmutilacion\b/i,
  /\bdecapitacion\b/i,
  /\bsuicidio\b/i,
  /\bautolesion\b/i,
  /\bnarcotrafico\b/i,
  /\bcocaina\b/i,
  /\bcontenido\s+adulto\b/i,
  /\bsolo\s+adultos\b/i,
  /\bpara\s+adultos\b/i,
  /\bsin\s+censura\b/i,
  /\bescort\b/i,
  /\bcamgirl\b/i,
  /\bprostitucion\b/i,
  /\bpack\s+de\s+fotos\b/i,
  /\bpacks\s+filtrados\b/i
];

const GAMBLING_PATTERNS = [
  /\bcasino(?:s)?\b/i,
  /\bapuesta(?:s)?\b/i,
  /\bapostar\b/i,
  /\bcasa\s+de\s+apuestas\b/i,
  /\b1xbet\b/i,
  /\bbet365\b/i,
  /\bbetano\b/i,
  /\bcodere\b/i,
  /\bbplay\b/i,
  /\bbetsson\b/i,
  /\bbetwarrior\b/i,
  /\broobet\b/i,
  /\bbc\.?game\b/i,
  /\bstake\.com\b/i,
  /\btragamonedas\b/i,
  /\bslots?\b/i,
  /\bruleta\b/i,
  /\bpoker\b/i,
  /\bblackjack\b/i,
  /\bquiniela\b/i,
  /\bloter[i]a\b/i,
  /\bbingo\b/i,
  /\bbono\s+de\s+bienvenida\b/i,
  /\bgiros\s+gratis\b/i,
  /\bfree\s+spins\b/i,
  /\baviator\b/i,
  /\bplinko\b/i,
  /\bcrazy\s+time\b/i,
  /\bganar?\s+dinero\s+jugando\b/i,
  /\bpronosticos\s+deportivos\b/i,
  /\btipster\b/i,
  /\bjackpot\b/i,
  /\btimba\b/i,
  /\braspadita\b/i,
  /\bjuega\s+y\s+gana\b/i
];

const PAYMENT_SOLICITATION_PATTERNS = [
  /\bvip\s+pago\b/i,
  /\bcanal\s+vip\b/i,
  /\bgrupo\s+vip\b/i,
  /\bcontenido\s+vip\b/i,
  /\bacceso\s+vip\b/i,
  /\bcanal\s+de\s+pago\b/i,
  /\bgrupo\s+de\s+pago\b/i,
  /\bcontenido\s+de\s+pago\b/i,
  /\bsuscripcion\s+paga\b/i,
  /\bmembresia\s+(?:paga|vip)\b/i,
  /\bpaga\s+aqui\b/i,
  /\bpagar\s+para\s+ver\b/i,
  /\bcomprar\s+acceso\b/i,
  /\bventa\s+de\s+contenido\b/i,
  /\bmercadopago\b/i,
  /\bmercado\s+pago\b/i,
  /\bpaypal\b/i,
  /\bbinance\b/i,
  /\busdt\b/i,
  /\btrading\b/i,
  /\bforex\b/i,
  /\binvertir\s+dinero\b/i,
  /\bgana(?:r)?\s+dinero\b/i,
  /\bduplica\s+tu\s+dinero\b/i,
  /\bingresos\s+extra\b/i,
  /\blibertad\s+financiera\b/i,
  /\bcredito\s+rapido\b/i,
  /\bprestamo(?:s)?\s+inmediato\b/i,
  /\bsorteo\s+en\s+efectivo\b/i,
  /\bpremio\s+en\s+efectivo\b/i,
  /\bdeposita\s+ahora\b/i,
  /\brecarga\s+ahora\b/i,
  /\bcodigo\s+promocional\b/i,
  /\bcbu\b/i,
  /\bcvu\b/i,
  /\balias\s+bancario\b/i,
  /\bhaz\s+tu\s+pago\b/i,
  /\benvia\s+tu\s+pago\b/i,
  /\btransferencia\s+para\s+(?:acceder|entrar|unirse)\b/i
];

const PROHIBITED_PLATFORM_PATTERNS = [
  /\bonly\s*fans\b/i,
  /\bfansly\b/i,
  /\bcafecito\.app\b/i,
  /\bcafecito\b/i,
  /\bmatecito\b/i,
  /\bpatreon\b/i,
  /\bloverfans\b/i,
  /\bprivacy\.com\b/i,
  /\bchaturbate\b/i,
  /\bstripchat\b/i,
  /\bcam4\b/i,
  /\bbongacams\b/i,
  /\bmyfreecams\b/i,
  /\bbrazzers\b/i,
  /\bxvideos\b/i,
  /\bxnxx\b/i,
  /\bpornhub\b/i,
  /\bredtube\b/i,
  /\byouporn\b/i,
  /\bdark\s*web\b/i,
  /\bdeep\s*web\b/i,
  /\bpirateria\b/i,
  /\bapk\s*mod\b/i,
  /\biptv\b/i,
  /\bmagis\s*tv\b/i,
  /\bmagistv\b/i,
  /\bcuevana\b/i,
  /\bpelisplus\b/i
];

const LINK_SOLICITATION_PATTERNS = [
  /\b(?:link|enlace)\s+en\s+(?:la\s+)?(?:bio|biografia|perfil|comentarios)\b/i,
  /\bentra\s+al\s+(?:link|enlace)\b/i,
  /\bhaz\s+clic\s+en\s+el\s+(?:link|enlace)\b/i,
  /\bregistrate\s+en\s+el\s+(?:link|enlace)\b/i
];

function ensureUploadsDir() {
  try {
    if (!fs.existsSync(UPLOADS_DIR)) {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    }
  } catch (err) {
    console.warn('No se pudo crear public/uploads:', err.message);
  }
}

function normalizarSinAcentos(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripTags(html) {
  return String(html || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Elimina absolutamente todas las URLs, dominios sueltos, menciones @ y tags <a> de un texto.
 */
function sanitizarTextoSinLinks(text) {
  let out = String(text || '');
  // Quitar etiquetas HTML dejando texto interno si lo hubiera
  out = out.replace(/<a\b[^>]*>([\s\S]*?)<\/a>/gi, '$1');
  out = out.replace(/<[^>]*>/g, ' ');
  // Quitar URLs con protocolo o www
  out = out.replace(/https?:\/\/[^\s<>"{}|\\^`[\]]+/gi, '');
  out = out.replace(/\bwww\.[^\s<>"{}|\\^`[\]]+/gi, '');
  // Quitar enlaces t.me / telegram.me / wa.me
  out = out.replace(/\b(?:t\.me|telegram\.me|telegram\.dog|wa\.me|bit\.ly|tinyurl\.com)\/[^\s<>"{}|\\^`[\]]*/gi, '');
  // Quitar dominios sueltos tipo sitio.com, portal.com.ar, app.bet, etc.
  out = out.replace(/(?:^|\s)[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|ar|es|mx|co|cl|pe|uy|br|io|me|tv|bet|vip|xyz|info|biz|club|online|site|store|app|link|gg|cc|ly|to)(?:\/\S*)?/gi, ' ');
  // Quitar menciones @usuario / @bot
  out = out.replace(/@[A-Za-z0-9_]{2,}/g, '');
  // Limpiar espacios múltiples
  out = out.replace(/[ \t]{2,}/g, ' ').replace(/\s+([.,;:!?])/g, '$1').trim();
  return out;
}

/**
 * Limpia el HTML generado para asegurar que NO contenga etiquetas <a>, scripts, iframes ni URLs en texto.
 */
function sanitizarHtmlSinLinks(html) {
  if (!html) return '';
  try {
    const $ = cheerio.load(`<div id="tgvn-root">${html}</div>`);
    const root = $('#tgvn-root');

    root.find('script, iframe, object, embed, form').remove();
    root.find('a').each((_, el) => {
      const linkText = sanitizarTextoSinLinks($(el).text());
      if (linkText) {
        $(el).replaceWith(escapeHtml(linkText));
      } else {
        $(el).remove();
      }
    });

    // Limpiar URLs dentro de nodos de texto sin tocar etiquetas <video> o <img> válidas
    root.find('p, h1, h2, h3, h4, li, span, strong, em, blockquote').each((_, el) => {
      if ($(el).children('video, img').length > 0) return;
      $(el).contents().each((__, node) => {
        if (node.type === 'text' && node.data) {
          node.data = sanitizarTextoSinLinks(node.data);
        }
      });
    });

    // Eliminar párrafos que quedaron vacíos tras quitar links
    root.find('p, h3').each((_, el) => {
      if ($(el).children('video, img').length === 0 && $(el).text().trim() === '') {
        $(el).remove();
      }
    });

    return root.html() || '';
  } catch (e) {
    return `<p>${escapeHtml(sanitizarTextoSinLinks(html))}</p>`;
  }
}

/**
 * Normaliza la entrada del administrador: canal (@usuario, t.me/...), enlace privado o token de Bot.
 */
function normalizarEntradaTelegram(rawInput, botToken = '') {
  const raw = String(rawInput || '').trim();
  const explicitToken = String(botToken || '').trim();

  const info = {
    raw,
    mode: 'public_channel',
    slug: '',
    botToken: explicitToken,
    isInvite: false,
    isBotName: false,
    isQuery: false,
    previewUrl: '',
    publicUrl: ''
  };

  // Token explícito o prefijo bot:<token> o formato <digits>:<secret>
  if (explicitToken) {
    info.mode = 'bot_api';
    info.botToken = explicitToken;
    return info;
  }

  const botPrefixMatch = raw.match(/^bot:\s*(\d{5,15}:[A-Za-z0-9_-]{20,})$/i);
  if (botPrefixMatch) {
    info.mode = 'bot_api';
    info.botToken = botPrefixMatch[1];
    return info;
  }

  if (/^\d{5,15}:[A-Za-z0-9_-]{20,}$/.test(raw)) {
    info.mode = 'bot_api';
    info.botToken = raw;
    return info;
  }

  if (!raw) {
    return info;
  }

  // Enlaces de invitación privados (t.me/+xxxx o joinchat/xxxx)
  if (/(?:t\.me|telegram\.me)\/(?:\+|joinchat\/)([A-Za-z0-9_-]+)/i.test(raw)) {
    info.isInvite = true;
    return info;
  }

  let slug = '';
  const urlMatch = raw.match(/(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me|telegram\.dog)\/(?:s\/)?([A-Za-z0-9_]{3,})(?:\/\d+)?/i);
  if (urlMatch) {
    slug = urlMatch[1];
  } else if (raw.startsWith('@')) {
    slug = raw.slice(1).replace(/[^A-Za-z0-9_]/g, '');
  } else if (/^[A-Za-z0-9_]{3,64}$/.test(raw)) {
    slug = raw;
  } else {
    info.isQuery = true;
  }

  if (slug) {
    info.slug = slug;
    info.isBotName = /bot$/i.test(slug);
    info.previewUrl = `https://t.me/s/${encodeURIComponent(slug)}`;
    info.publicUrl = `https://t.me/${encodeURIComponent(slug)}`;
  }

  return info;
}

/**
 * Limpia el texto original de Telegram: elimina spam promocional y cualquier enlace/mención.
 */
function limpiarCaptionSinLinks(rawText) {
  const raw = String(rawText || '').trim();
  if (!raw) {
    return { cleanText: '', hashtags: [] };
  }

  const hashtags = [];
  const tagMatches = raw.match(/#([A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9_]{2,40})/gu) || [];
  for (const tag of tagMatches) {
    const cleanTag = '#' + tag.slice(1).replace(/[^\p{L}\p{N}_]/gu, '');
    if (cleanTag.length > 2 && !hashtags.includes(cleanTag)) {
      hashtags.push(cleanTag);
    }
  }

  const lines = raw.split(/\r?\n/);
  const cleanLines = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^#[A-Za-z0-9_ÁÉÍÓÚÜÑáéíóúüñ]+$/u.test(trimmed)) continue;
    if (SPAM_LINE_PATTERNS.some((pat) => pat.test(trimmed))) continue;

    let cleanLine = trimmed.replace(/^\[|\]$/g, '').trim();
    cleanLine = sanitizarTextoSinLinks(cleanLine);
    // Eliminar hashtags sueltos al final de la línea
    cleanLine = cleanLine.replace(/(?:\s*#[A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9_]+)+\s*$/gu, '').trim();
    if (cleanLine && cleanLine.length >= 3) {
      cleanLines.push(cleanLine);
    }
  }

  const cleanText = cleanLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return { cleanText, hashtags };
}

/**
 * Evalúa estrictamente que el video sea apto todo público y no incite a juego, pagos o plataformas prohibidas.
 */
function evaluarVideoAptoTodoPublico(videoItem) {
  const rawCaption = String(videoItem.raw_caption || '');
  const cleanCaption = String(videoItem.clean_caption || '');
  const tags = Array.isArray(videoItem.original_hashtags) ? videoItem.original_hashtags.join(' ') : '';
  const combined = `${rawCaption}\n${cleanCaption}\n${tags}`;
  const normalized = normalizarSinAcentos(combined);

  const checkGroup = (patterns, categoriaBloqueo, prefijoMotivo) => {
    for (const pat of patterns) {
      const m = normalized.match(pat);
      if (m) {
        return {
          apto: false,
          categoriaBloqueo,
          motivo: `${prefijoMotivo} (término detectado: "${m[0].trim()}")`
        };
      }
    }
    return null;
  };

  const adultHit = checkGroup(
    ADULT_UNSAFE_PATTERNS,
    'contenido_no_apto',
    'No apto para todo público (+18 / violencia / sustancias)'
  );
  if (adultHit) return adultHit;

  const gamblingHit = checkGroup(
    GAMBLING_PATTERNS,
    'juego_apuestas',
    'Incitación al juego, apuestas o azar'
  );
  if (gamblingHit) return gamblingHit;

  const paymentHit = checkGroup(
    PAYMENT_SOLICITATION_PATTERNS,
    'pagos_dinero',
    'Incitación a pagos, cobros, suscripciones o promesas de dinero'
  );
  if (paymentHit) return paymentHit;

  const platformHit = checkGroup(
    PROHIBITED_PLATFORM_PATTERNS,
    'plataforma_prohibida',
    'Mención o promoción de plataforma prohibida'
  );
  if (platformHit) return platformHit;

  const linkSpamHit = checkGroup(
    LINK_SOLICITATION_PATTERNS,
    'spam_enlaces',
    'Promoción orientada a derivar tráfico mediante enlaces externos'
  );
  if (linkSpamHit) return linkSpamHit;

  return { apto: true, categoriaBloqueo: '', motivo: '' };
}

/**
 * Sugiere canales públicos relacionados si el usuario ingresó un bot o nombre ambiguo.
 */
function suggestChannelsByQuery(query) {
  const q = normalizarSinAcentos(query);
  const suggestions = [];
  if (q.includes('sabias')) {
    suggestions.push('@SabiasQue', '@SabiasQueOficial');
  }
  if (q.includes('dato') || q.includes('curios') || q.includes('community') || suggestions.length === 0) {
    suggestions.push('@UnDatoCurioso', '@Curiosidades');
  }
  return Array.from(new Set(suggestions));
}

/**
 * Diagnostica qué ocurre cuando un slug de Telegram no expone vista web pública t.me/s/.
 */
async function diagnosticarSlugNoPublico(slug, normalizedInfo) {
  const suggestions = suggestChannelsByQuery(slug);
  let title = '';
  let desc = '';
  const linkedChannels = [];

  try {
    const res = await fetch(normalizedInfo.publicUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36'
      },
      signal: AbortSignal.timeout(12000)
    });
    if (res.ok) {
      const html = await res.text();
      const $ = cheerio.load(html);
      title = $('.tgme_page_title span').first().text().trim();
      desc = $('.tgme_page_description').first().text().trim();

      // Buscar canales mencionados en la biografía del bot (ej. @UnDatoCurioso o t.me/Canal)
      const bioMatches = desc.match(/(?:@|t\.me\/)([A-Za-z0-9_]{3,})/gi) || [];
      for (const m of bioMatches) {
        const cleanedSlug = m.replace(/^@|^t\.me\//i, '');
        if (cleanedSlug && !/bot$/i.test(cleanedSlug)) {
          linkedChannels.push('@' + cleanedSlug);
        }
      }
    }
  } catch (e) {
    // Silenciar fallo de diagnóstico secundario
  }

  const allSuggestions = Array.from(new Set([...linkedChannels, ...suggestions]));

  if (normalizedInfo.isBotName || /\bbot\b/i.test(title) || /\bbot\b/i.test(desc)) {
    return {
      code: 'telegram_bot_detected',
      suggestions: allSuggestions,
      message: `"@${slug}" (${title || 'Bot'}) es un Bot de Telegram sin vista web pública. Si es tu propio bot, ingresa su Token de Bot en el campo "Token de Bot" para leer los videos que recibe. Si buscabas el canal público asociado, prueba con: ${allSuggestions.join(', ')}.`
    };
  }

  return {
    code: 'channel_not_public',
    suggestions: allSuggestions,
    message: `No se encontró vista previa pública en t.me/s/${slug}. Puede ser un canal privado sin enlace público o un usuario inexistente. Canales sugeridos: ${allSuggestions.join(', ')}.`
  };
}

/**
 * Parsea el HTML de https://t.me/s/<slug> y extrae los videos aplicando el filtro estricto.
 */
function parseTelegramPreviewHtml(html, slug, limit = 5) {
  const $ = cheerio.load(html);
  const channelTitle = $('.tgme_channel_info_header_title span').first().text().trim();
  const channelDesc = $('.tgme_channel_info_description').first().text().trim();
  const subscribers = $('.tgme_channel_info_counter .counter_value').first().text().trim();

  const msgEls = $('div.tgme_widget_message[data-post]');
  const totalMessages = msgEls.length;
  const videos = [];
  const rejectedVideos = [];

  for (let i = msgEls.length - 1; i >= 0; i--) {
    const msg = $(msgEls[i]);
    const postId = msg.attr('data-post') || '';
    const videoEl = msg.find('video.tgme_widget_message_video, video[src]').first();
    const thumbEl = msg.find('i.tgme_widget_message_video_thumb').first();

    if (!videoEl.length && !thumbEl.length) continue;

    const videoUrl = (videoEl.attr('src') || '').trim();
    let thumbUrl = '';
    const style = thumbEl.attr('style') || '';
    const bgMatch = style.match(/background-image\s*:\s*url\(['"]?([^'")]+)['"]?\)/i);
    if (bgMatch) {
      thumbUrl = bgMatch[1].replace(/&amp;/g, '&').trim();
    }

    // Necesitamos un video MP4 reproducible (priorizar los que traen videoUrl)
    if (!videoUrl) continue;

    const duration = msg.find('time.message_video_duration').first().text().trim();
    const views = msg.find('span.tgme_widget_message_views').first().text().trim();
    const dateIso = msg.find('a.tgme_widget_message_date time').first().attr('datetime') || '';

    const textEl = msg.find('div.tgme_widget_message_text').first();
    let rawCaption = '';
    if (textEl.length) {
      textEl.find('br').replaceWith('\n');
      rawCaption = textEl.text().trim();
    }

    const cleaned = limpiarCaptionSinLinks(rawCaption);
    const candidate = {
      post_id: postId,
      channel_slug: slug,
      channel_title: channelTitle || slug,
      video_url: videoUrl,
      thumb_url: thumbUrl,
      duration,
      views,
      date: dateIso,
      raw_caption: rawCaption,
      clean_caption: cleaned.cleanText,
      original_hashtags: cleaned.hashtags,
      needs_visual_ai: cleaned.cleanText.length < 25,
      source_type: 'public_channel'
    };

    const evalResult = evaluarVideoAptoTodoPublico(candidate);
    if (!evalResult.apto) {
      rejectedVideos.push({
        post_id: postId,
        motivo: evalResult.motivo,
        categoriaBloqueo: evalResult.categoriaBloqueo
      });
      continue;
    }

    videos.push(candidate);
    if (videos.length >= limit) break;
  }

  return {
    channel_slug: slug,
    channel_title: channelTitle || slug,
    channel_desc: sanitizarTextoSinLinks(channelDesc),
    subscribers,
    total_messages: totalMessages,
    videos,
    rejected_videos: rejectedVideos
  };
}

/**
 * Scrapea un canal público de Telegram desde t.me/s/<slug>.
 */
async function scrapearCanalPublicoTelegram(channelInput, limit = 5) {
  const normalized = normalizarEntradaTelegram(channelInput);

  if (normalized.isInvite) {
    throw new Error('Has ingresado un enlace de invitación privado (t.me/+...). Telegram no expone vista web pública para enlaces privados; utiliza un canal público (@canal) o un Bot de Telegram con su token.');
  }

  if (normalized.isQuery || !normalized.slug) {
    const suggestions = suggestChannelsByQuery(channelInput);
    throw new Error(`Ingresaste "${channelInput}" sin formato @canal o enlace t.me/. Prueba con un @usuario público como: ${suggestions.join(', ')}.`);
  }

  const response = await fetch(normalized.previewUrl, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
      'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8'
    },
    signal: AbortSignal.timeout(20000)
  });

  if (!response.ok) {
    throw new Error(`No se pudo acceder a la vista web del canal @${normalized.slug} (HTTP ${response.status}).`);
  }

  const html = await response.text();
  const parsed = parseTelegramPreviewHtml(html, normalized.slug, Math.max(limit, 6));

  if (parsed.total_messages === 0 && parsed.videos.length === 0 && parsed.rejected_videos.length === 0) {
    const diag = await diagnosticarSlugNoPublico(normalized.slug, normalized);
    const err = new Error(diag.message);
    err.suggestions = diag.suggestions;
    err.code = diag.code;
    throw err;
  }

  if (parsed.videos.length === 0) {
    if (parsed.rejected_videos.length > 0) {
      throw new Error(`Se encontraron ${parsed.rejected_videos.length} videos en @${normalized.slug}, pero todos fueron descartados por el filtro de seguridad (${parsed.rejected_videos[0].motivo}).`);
    }
    throw new Error(`El canal "${parsed.channel_title}" (@${parsed.channel_slug}) no tiene videos MP4 accesibles en sus mensajes recientes (mensajes analizados: ${parsed.total_messages}).`);
  }

  return parsed;
}

/**
 * Descarga un archivo desde Telegram Bot API a public/uploads/ (evita exponer el bot token).
 */
async function descargarArchivoBotTelegram(botToken, fileId, destFileName) {
  if (!fileId) return '';
  ensureUploadsDir();
  const fileRes = await fetch(`https://api.telegram.org/bot${botToken}/getFile?file_id=${encodeURIComponent(fileId)}`, {
    signal: AbortSignal.timeout(15000)
  });
  if (!fileRes.ok) return '';
  const fileData = await fileRes.json();
  if (!fileData.ok || !fileData.result || !fileData.result.file_path) return '';

  const remotePath = fileData.result.file_path;
  const binRes = await fetch(`https://api.telegram.org/file/bot${botToken}/${remotePath}`, {
    signal: AbortSignal.timeout(45000)
  });
  if (!binRes.ok) return '';

  const buf = Buffer.from(await binRes.arrayBuffer());
  const outPath = path.join(UPLOADS_DIR, destFileName);
  fs.writeFileSync(outPath, buf);
  return `/uploads/${destFileName}`;
}

/**
 * Scrapea videos recibidos por un Bot de Telegram mediante Bot API (getUpdates).
 */
async function scrapearBotTelegram(botToken, limit = 5) {
  const token = String(botToken || '').trim();
  if (!token) {
    throw new Error('Falta el Token del Bot de Telegram.');
  }

  const meRes = await fetch(`https://api.telegram.org/bot${token}/getMe`, {
    signal: AbortSignal.timeout(12000)
  });
  if (!meRes.ok) {
    throw new Error(`El Token de Bot fue rechazado por Telegram (HTTP ${meRes.status}).`);
  }
  const meJson = await meRes.json();
  if (!meJson.ok || !meJson.result) {
    throw new Error('No se pudo validar el Bot de Telegram con ese Token.');
  }

  const botUser = meJson.result.username || 'TelegramBot';
  const botTitle = meJson.result.first_name || botUser;

  const updRes = await fetch(`https://api.telegram.org/bot${token}/getUpdates?limit=100`, {
    signal: AbortSignal.timeout(20000)
  });
  if (!updRes.ok) {
    throw new Error(`Error al leer actualizaciones del bot @${botUser} (HTTP ${updRes.status}).`);
  }
  const updJson = await updRes.json();
  if (!updJson.ok) {
    throw new Error(updJson.description || 'Error al obtener mensajes del bot.');
  }

  const updates = Array.isArray(updJson.result) ? updJson.result : [];
  const videos = [];
  const rejectedVideos = [];
  const seenMsgIds = new Set();

  for (let i = updates.length - 1; i >= 0; i--) {
    const upd = updates[i];
    const msg = upd.channel_post || upd.message;
    if (!msg) continue;

    const videoObj = msg.video || (msg.document && msg.document.mime_type && msg.document.mime_type.startsWith('video/') ? msg.document : null);
    if (!videoObj || !videoObj.file_id) continue;

    const chatSlug = (msg.chat && (msg.chat.username || String(msg.chat.id))) || botUser;
    const postId = `bot_${botUser}_${chatSlug}_${msg.message_id}`;
    if (seenMsgIds.has(postId)) continue;
    seenMsgIds.add(postId);

    const rawCaption = msg.caption || msg.text || '';
    const cleaned = limpiarCaptionSinLinks(rawCaption);
    const durSec = Number(videoObj.duration || 0);
    const durFmt = durSec > 0 ? `${Math.floor(durSec / 60)}:${String(durSec % 60).padStart(2, '0')}` : '';

    const candidate = {
      post_id: postId,
      channel_slug: botUser,
      channel_title: (msg.chat && msg.chat.title) || botTitle,
      video_url: '',
      thumb_url: '',
      bot_video_file_id: videoObj.file_id,
      bot_thumb_file_id: (videoObj.thumbnail && videoObj.thumbnail.file_id) || (videoObj.thumb && videoObj.thumb.file_id) || '',
      duration: durFmt,
      views: '',
      date: msg.date ? new Date(msg.date * 1000).toISOString() : new Date().toISOString(),
      raw_caption: rawCaption,
      clean_caption: cleaned.cleanText,
      original_hashtags: cleaned.hashtags,
      needs_visual_ai: cleaned.cleanText.length < 25,
      source_type: 'bot_api'
    };

    const evalResult = evaluarVideoAptoTodoPublico(candidate);
    if (!evalResult.apto) {
      rejectedVideos.push({
        post_id: postId,
        motivo: evalResult.motivo,
        categoriaBloqueo: evalResult.categoriaBloqueo
      });
      continue;
    }

    // Descargar archivos del bot a local sin exponer el token
    const safeBase = postId.replace(/[^A-Za-z0-9_-]/g, '_');
    const localVideoUrl = await descargarArchivoBotTelegram(token, candidate.bot_video_file_id, `tg_vid_${safeBase}.mp4`);
    if (!localVideoUrl) continue;
    candidate.video_url = localVideoUrl;
    candidate.local_video_url = localVideoUrl;

    if (candidate.bot_thumb_file_id) {
      const localThumbUrl = await descargarArchivoBotTelegram(token, candidate.bot_thumb_file_id, `tg_thumb_${safeBase}.jpg`);
      if (localThumbUrl) {
        candidate.thumb_url = path.join(__dirname, 'public', localThumbUrl.replace(/^\//, ''));
        candidate.thumb_public_url = localThumbUrl;
      }
    }

    delete candidate.bot_video_file_id;
    delete candidate.bot_thumb_file_id;
    videos.push(candidate);
    if (videos.length >= limit) break;
  }

  if (videos.length === 0) {
    if (rejectedVideos.length > 0) {
      throw new Error(`El bot @${botUser} tenía ${rejectedVideos.length} videos, pero fueron bloqueados por el filtro de seguridad (${rejectedVideos[0].motivo}).`);
    }
    throw new Error(`El bot @${botUser} está conectado, pero no tiene videos nuevos en sus actualizaciones recientes (envíale o reenvíale un video al bot o agrégalo como administrador de un canal).`);
  }

  return {
    channel_slug: botUser,
    channel_title: botTitle,
    channel_desc: `Bot de Telegram @${botUser}`,
    subscribers: '',
    total_messages: updates.length,
    videos,
    rejected_videos: rejectedVideos
  };
}

/**
 * Unifica scraping de canal público o bot según la entrada.
 */
async function scrapearFuenteTelegram(channelInput, botToken = '', limit = 5) {
  const norm = normalizarEntradaTelegram(channelInput, botToken);
  if (norm.mode === 'bot_api') {
    return scrapearBotTelegram(norm.botToken, limit);
  }
  return scrapearCanalPublicoTelegram(channelInput, limit);
}

/**
 * Lee las claves API de Gemini y Z.ai desde la tabla configuraciones.
 */
function obtenerClavesIA(db) {
  return new Promise((resolve) => {
    db.all("SELECT clave, valor FROM configuraciones WHERE clave IN ('gemini_api_key', 'groq_api_key', 'zai_api_key')", (err, rows) => {
      if (err || !rows) return resolve({ geminiKeys: [], groqKeys: [], zaiKey: '' });
      const map = {};
      rows.forEach((r) => { map[r.clave] = r.valor; });
      const geminiKeys = map.gemini_api_key
        ? String(map.gemini_api_key).split(',').map((k) => k.trim()).filter(Boolean)
        : [];
      const groqKeys = map.groq_api_key
        ? String(map.groq_api_key).split(',').map((k) => k.trim()).filter(Boolean)
        : [];
      const zaiKey = map.zai_api_key ? String(map.zai_api_key).trim() : '';
      resolve({ geminiKeys, groqKeys, zaiKey });
    });
  });
}

async function fetchImageInlinePart(thumbSource) {
  if (!thumbSource) return null;
  try {
    let buffer = null;
    let mimeType = 'image/jpeg';
    if (fs.existsSync(thumbSource)) {
      buffer = fs.readFileSync(thumbSource);
    } else if (thumbSource.startsWith('http://') || thumbSource.startsWith('https://')) {
      const res = await fetch(thumbSource, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(12000)
      });
      if (!res.ok) return null;
      const ct = res.headers.get('content-type');
      if (ct && ct.startsWith('image/')) mimeType = ct.split(';')[0];
      buffer = Buffer.from(await res.arrayBuffer());
    }
    if (!buffer || buffer.length === 0 || buffer.length > 4 * 1024 * 1024) return null;
    return {
      inlineData: {
        mimeType,
        data: buffer.toString('base64')
      }
    };
  } catch (e) {
    return null;
  }
}

function trimWordsClean(text, maxWords) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  const sliced = words.slice(0, maxWords);
  const connectors = new Set(['a', 'de', 'del', 'la', 'el', 'los', 'las', 'un', 'una', 'que', 'y', 'o', 'en', 'con', 'por', 'para', 'tan']);
  while (sliced.length > 2 && connectors.has(sliced[sliced.length - 1].toLowerCase())) {
    sliced.pop();
  }
  return sliced.join(' ');
}

function extractKeywords(text) {
  const stopwords = new Set([
    'para', 'como', 'esto', 'esta', 'este', 'unos', 'unas', 'sobre', 'entre', 'desde',
    'hasta', 'video', 'canal', 'datos', 'puede', 'tiene', 'cuando', 'donde', 'porque',
    'pero', 'solo', 'todo', 'todos', 'todas', 'muy', 'mas', 'entretenimiento', 'curiosidades'
  ]);
  const clean = normalizarSinAcentos(text);
  const words = clean.split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !stopwords.has(w) && !/^\d+$/.test(w));
  return Array.from(new Set(words));
}

function hashTextoSimple(str) {
  const input = String(str || '');
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = ((hash << 5) - hash + input.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

/**
 * Selecciona una pregunta o llamado a la acción final variado y contextualizado
 * para invitar al lector a opinar, comentar o interactuar según la temática del video.
 */
function generarCierreInteraccionLector(texto = '', seed = '') {
  const textoClean = sanitizarTextoSinLinks(texto);
  const norm = normalizarSinAcentos(textoClean).toLowerCase();

  const poolUsoPractica = [
    '💬 Comentanos: ¿lo usarías en tu día a día o qué le cambiarías? ¡Te escucho!',
    '🤔 ¿Qué te pareció la nota? Comentanos si lo usarías o te parece poco práctico.',
    '🗣️ ¿Lo pondrías a prueba? Contanos si lo usarías en tu casa y qué opinás, ¡te escucho!',
    '🛠️ ¿Te animarías a probar esta idea o preferís lo clásico? Dejanos tu opinión, ¡te leemos!'
  ];

  const poolNaturalezaCiencia = [
    '💬 ¿Qué te pareció la nota? Te escucho: ¿conocías este dato o te sorprendió?',
    '🌎 ¿Ya sabías que existía algo así? Comentanos qué fue lo que más te llamó la atención.',
    '🧠 ¿Conocías esta curiosidad o es la primera vez que la ves? Contanos tu impresión, ¡te escucho!',
    '🔍 ¿Qué pensás de este fenómeno? Dejanos tu comentario y contanos si habías visto algo parecido.'
  ];

  const poolDestrezaImpacto = [
    '🔥 ¿Te animarías a intentarlo o preferís mirarlo de lejos? Comentanos, ¡te escucho!',
    '💬 ¿Qué harías vos en una situación así? Contanos qué te pareció la nota, ¡te leemos!',
    '⚡ ¿Creés que es puro entrenamiento o demasiada audacia? Dejanos tu opinión en los comentarios.',
    '👏 ¿Qué te pareció la escena? Te escucho: ¿te animarías a vivir algo así?'
  ];

  const poolGeneral = [
    '💬 ¿Qué te pareció la nota? Te escucho: dejanos tu opinión sobre este video.',
    '🗣️ Comentanos: ¿lo usarías, te sorprendió o qué pensás de lo que muestra el clip? ¡Te leemos!',
    '🤔 ¿Qué opinás sobre esto? Contanos tu mirada al respecto, ¡te escucho!',
    '✍️ ¿Qué fue lo que más te llamó la atención de la nota? Comentanos, ¡te escucho!'
  ];

  let pool = poolGeneral;
  if (
    /\b(usar\w*|usarias|invent\w*|herramienta\w*|truco\w*|dispositivo\w*|maquina\w*|metodo\w*|tecnica\w*|probar\w*|funciona\w*|disen\w*|cocin\w*|receta\w*|hogar\w*|casa|auto\w*|vehiculo\w*|celular\w*|telefono\w*|ropa|accesorio\w*|gadget\w*|diy|fabricar\w*|construir\w*|crearon|sirve\w*)\b/.test(norm)
  ) {
    pool = poolUsoPractica;
  } else if (
    /\b(animal\w*|especie\w*|naturaleza|planta\w*|flor\w*|insecto\w*|mantis|mar|oceano\w*|planeta\w*|espacio|ciencia\w*|historia\w*|cerebro\w*|cuerpo|bosque\w*|selva\w*|ave\w*|perro\w*|gato\w*|peces|pez|volcan\w*|universo|tierra|fisica|biologia|quimica|descubrieron)\b/.test(norm)
  ) {
    pool = poolNaturalezaCiencia;
  } else if (
    /\b(peligro\w*|altura\w*|velocidad\w*|record\w*|desafio\w*|habilidad\w*|maniobra\w*|salto\w*|rescate\w*|extremo\w*|riesgo\w*|impactante\w*|fuego|tormenta\w*|increible\w*)\b/.test(norm)
  ) {
    pool = poolDestrezaImpacto;
  }

  const idx = hashTextoSimple(`${seed}|${norm}`) % pool.length;
  return pool[idx];
}

/**
 * Asegura que el cuerpo HTML cierre invitando al lector a dar su opinión sin duplicar CTAs.
 */
function asegurarCierreOpinionEnBody(bodyHtml, textoContexto = '', seed = '', customCta = '') {
  const html = String(bodyHtml || '').trim();
  const customClean = sanitizarTextoSinLinks(customCta || '');

  try {
    const $ = cheerio.load(`<div id="tgvn-body-wrap">${html}</div>`);
    const wrap = $('#tgvn-body-wrap');
    const existingCta = wrap.find('p.tgvn-reader-cta');
    if (existingCta.length > 0 && existingCta.last().text().trim()) {
      return wrap.html() || html;
    }

    const lastP = wrap.children('p').last();
    const lastTextNorm = normalizarSinAcentos(lastP.text()).toLowerCase();
    const yaInvitaOpinion = /(te escucho|te leemos|comentanos|contanos|tu opinion|lo usarias|que te parecio|que opinas|te animarias|conocias este dato|dejanos tu comentario)/.test(
      lastTextNorm
    );

    if (yaInvitaOpinion && lastP.length > 0) {
      lastP.addClass('tgvn-reader-cta');
      return wrap.html() || html;
    }

    const fallbackContext = `${textoContexto} ${wrap.text()}`.trim();
    const ctaTexto = customClean && customClean.length >= 12
      ? customClean
      : generarCierreInteraccionLector(fallbackContext, seed);

    wrap.append(`<p class="tgvn-reader-cta"><strong>${escapeHtml(ctaTexto)}</strong></p>`);
    return wrap.html() || html;
  } catch (e) {
    const ctaTexto = customClean || generarCierreInteraccionLector(textoContexto, seed);
    return `${html}\n<p class="tgvn-reader-cta"><strong>${escapeHtml(ctaTexto)}</strong></p>`.trim();
  }
}

/**
 * Generador periodístico local cuando no hay API Key de IA o como respaldo automático.
 */
function generarPaqueteLocalPeriodistico(videoItem, tone = 'fun_curious') {
  const rawClean = sanitizarTextoSinLinks(videoItem.clean_caption || '');
  const duration = String(videoItem.duration || '').trim();
  const origTags = Array.isArray(videoItem.original_hashtags) ? videoItem.original_hashtags : [];

  let baseSentence = rawClean.replace(/\s+/g, ' ').trim();
  if (!baseSentence || baseSentence.length < 12) {
    baseSentence = 'Un sorprendente momento audiovisual que despertó curiosidad y debate en las redes por lo llamativo de la escena.';
  }

  let basePhrase = trimWordsClean(baseSentence, 10).replace(/[.,;:!?]+$/, '');
  if (basePhrase) {
    basePhrase = basePhrase.charAt(0).toUpperCase() + basePhrase.slice(1);
  } else {
    basePhrase = 'El fenómeno viral que sorprende a todos';
  }

  const hookPrefix = tone === 'news_viral'
    ? '🚨 Impactante:'
    : (tone === 'social_hook' ? '🔥 Imperdible:' : '🤯 ¿Sabías esto?');
  const title = `${hookPrefix} ${basePhrase}`;

  let hookSource = baseSentence.replace(/^(?:esto es|este es|aquí tienes|mira cómo)\s+(?:una?|el|la)\s+/i, '');
  let coverHook = trimWordsClean(hookSource, 6).replace(/[.,;:!?]+$/, '').toUpperCase();
  if (coverHook.length < 6) {
    coverHook = 'MIRA ESTE VIDEO VIRAL';
  }

  const coverBadge = /sabias/i.test(videoItem.channel_title || '')
    ? '¿SABÍAS QUE?'
    : (/dato/i.test(videoItem.channel_title || '') ? 'DATO CURIOSO' : 'CURIOSIDADES');

  const lead = `🎬 ${baseSentence}${duration ? ` Un registro breve de ${duration}` : ' Un clip breve'} que resume una historia llamativa para la sección de Entretenimiento y Curiosidades.`;
  const readerCta = generarCierreInteraccionLector(`${baseSentence} ${title}`, videoItem.post_id || baseSentence);

  const bodyHtml = [
    '<h3>🔍 Lo que muestra el video</h3>',
    `<p>${escapeHtml(baseSentence)}</p>`,
    '<h3>💡 Un fenómeno que despierta curiosidad</h3>',
    '<p>En pocos segundos, las imágenes condensan un hecho poco habitual que invita a observar cada detalle y descubrir un dato inesperado. El registro audiovisual completo puede reproducirse directamente en esta nota.</p>',
    `<p class="tgvn-reader-cta"><strong>${escapeHtml(readerCta)}</strong></p>`
  ].join('\n');

  const funFact = duration
    ? `Clip audiovisual de ${duration} seleccionado para la sección Entretenimiento y Curiosidades.`
    : 'Registro audiovisual seleccionado para la sección Entretenimiento y Curiosidades.';

  const keywords = extractKeywords(baseSentence);
  const hashtags = [...origTags];
  for (const kw of keywords) {
    hashtags.push('#' + kw.charAt(0).toUpperCase() + kw.slice(1));
  }
  for (const def of ['#Curiosidades', '#Entretenimiento', '#DatoCurioso', '#SabiasQue']) {
    hashtags.push(def);
  }

  return normalizeEditorialPackage(
    {
      title,
      cover_hook: coverHook,
      cover_badge: coverBadge,
      lead,
      body_html: bodyHtml,
      reader_cta: readerCta,
      fun_fact: funFact,
      hashtags: hashtags.slice(0, 6),
      apto_todo_publico: true,
      motivo_rechazo: '',
      model_used: 'local-editorial'
    },
    {
      seed: videoItem.post_id || title,
      contextText: baseSentence
    }
  );
}

function normalizeEditorialPackage(pkg, ctx = {}) {
  const hashtags = [];
  if (Array.isArray(pkg.hashtags)) {
    for (const t of pkg.hashtags) {
      const clean = sanitizarTextoSinLinks(String(t || '')).replace(/^#+/, '').replace(/[^\p{L}\p{N}_]/gu, '');
      if (clean && !hashtags.includes('#' + clean)) {
        hashtags.push('#' + clean);
      }
    }
  }

  const title = sanitizarTextoSinLinks(pkg.title || '🎬 Curiosidad viral que sorprende en redes');
  const lead = sanitizarTextoSinLinks(pkg.lead || '');
  const readerCta = sanitizarTextoSinLinks(pkg.reader_cta || '');
  const contextForCta = [ctx.contextText || '', title, lead].filter(Boolean).join(' ');
  const rawBodySanitized = sanitizarHtmlSinLinks(pkg.body_html || '');
  const bodyHtmlWithCta = asegurarCierreOpinionEnBody(
    rawBodySanitized,
    contextForCta,
    ctx.seed || title,
    readerCta
  );

  return {
    title,
    cover_hook: sanitizarTextoSinLinks(pkg.cover_hook || 'MIRA ESTE VIDEO VIRAL').toUpperCase().slice(0, 64),
    cover_badge: sanitizarTextoSinLinks(pkg.cover_badge || 'CURIOSIDADES').toUpperCase().slice(0, 24),
    lead,
    body_html: bodyHtmlWithCta,
    reader_cta: readerCta || generarCierreInteraccionLector(contextForCta, ctx.seed || title),
    fun_fact: sanitizarTextoSinLinks(pkg.fun_fact || ''),
    hashtags: hashtags.slice(0, 7),
    apto_todo_publico: pkg.apto_todo_publico !== false,
    motivo_rechazo: sanitizarTextoSinLinks(pkg.motivo_rechazo || ''),
    model_used: String(pkg.model_used || 'local-editorial')
  };
}

function buildEditorialPrompt(videoItem, tone, hasImage) {
  const toneMap = {
    fun_curious: 'Divertido, cercano, ágil y curioso; tono ameno de entretenimiento periodístico con 1 o 2 iconos expresivos en el título.',
    news_viral: 'Periodístico de alto impacto para portal digital de noticias, directo, claro y con gancho informativo atractivo.',
    social_hook: 'Dinámico y entretenido, frases cortas con gancho inmediato para lectores curiosos.'
  };
  const toneInstruction = toneMap[tone] || toneMap.fun_curious;
  const caption = sanitizarTextoSinLinks(videoItem.clean_caption || '') || '(El video no trae texto descriptivo; analiza el fotograma adjunto)';
  const duration = videoItem.duration || 'Breve';
  const visualNote = hasImage
    ? 'Se adjunta el fotograma del video para que analices la escena visual, describas la noticia con exactitud y verifiques que sea apto para todo público.'
    : 'No hay fotograma adjunto; redacta estrictamente en base al texto limpio.';

  return `Eres redactor de la sección "Entretenimiento y Curiosidades" del diario digital Pehuenia Online.
Tu tarea es redactar una nota periodística atractiva, humana y lista para publicar a partir de un video corto.

REGLAS ESTRICTAS:
1. SEGURIDAD TODO PÚBLICO: Evalúa el texto y el fotograma. Si el contenido es +18/sexual/violento explícito, o incita al juego/apuestas (casinos, slots, quiniela), pagos/dinero/cripto o plataformas prohibidas (OnlyFans, etc.), responde "apto_todo_publico": false y explica en "motivo_rechazo".
2. CERO LINKS Y CERO NOMBRES DE CANALES EXTERNOS: PROHIBIDO incluir enlaces (http, https, www, t.me), menciones @ o invitaciones a visitar canales externos o redes.
3. CERO ALUCINACIONES: No inventes cifras, lugares ni nombres propios que no surjan del texto o del fotograma.
4. ESTILO NATURAL DE DIARIO: Evita clichés de IA ("punto de inflexión", "revolucionario", "en el panorama actual", "descubre por qué importa").
5. CIERRE INTERACTIVO CON EL LECTOR (OBLIGATORIO): El último párrafo de "body_html" debe ser <p class="tgvn-reader-cta"><strong>...</strong></p> invitando al lector a dar su opinión y participar. Adapta esa invitación al tema exacto del video y varía las fórmulas (por ejemplo: "¿Qué te pareció la nota? Te escucho...", "Comentanos: ¿lo usarías en tu día a día?", "¿Te animarías a probarlo?", "¿Conocías este dato curioso? Contanos qué pensás"), buscando siempre generar respuesta del lector.
6. ${visualNote}
7. Tono requerido: ${toneInstruction}

<datos_video>
Duración: ${duration}
Texto limpio: ${caption}
</datos_video>

Devuelve ÚNICAMENTE un JSON válido (sin markdown) con estas claves exactas:
{
  "apto_todo_publico": true,
  "motivo_rechazo": "",
  "title": "Título periodístico con gancho atractivo (55-80 caracteres, sin enlaces)",
  "cover_hook": "TEXTO MUY CORTO DE 3 A 6 PALABRAS EN MAYÚSCULAS PARA LA PORTADA",
  "cover_badge": "ETIQUETA CORTA (EJ: CURIOSIDADES o ¿SABÍAS QUE?)",
  "lead": "Copete o bajada periodística de 1 a 2 frases con gancho (sin enlaces)",
  "body_html": "Cuerpo de la noticia en HTML (<p> y <h3> solamente, SIN etiquetas <a> ni URLs). Incluye 2 subtítulos <h3>, 2 a 3 párrafos claros estilo diario y cierra con un último párrafo <p class=\\"tgvn-reader-cta\\"><strong>...</strong></p> invitando al lector a opinar según el tema del video.",
  "reader_cta": "La misma frase corta de invitación al lector adaptada al tema (ej: ¿Qué te pareció la nota? Te escucho... o Comentanos, ¿lo usarías?)",
  "fun_fact": "Cápsula final breve de 1 frase con el dato curioso destacado.",
  "hashtags": ["#Curiosidades", "#Entretenimiento", "#DatoCurioso", "#Tendencias"]
}`;
}

/**
 * Genera el paquete editorial usando Gemini (cadena de modelos) o fallback local.
 */
async function generarPaqueteEditorialNoticia(videoItem, options = {}, db) {
  const tone = options.tone || 'fun_curious';
  const useAi = options.ai_enabled !== false;
  const multimodal = options.multimodal !== false;

  if (!useAi || !db) {
    return generarPaqueteLocalPeriodistico(videoItem, tone);
  }

  const { geminiKeys, groqKeys = [], zaiKey } = await obtenerClavesIA(db);
  if (geminiKeys.length === 0 && groqKeys.length === 0 && !zaiKey) {
    return generarPaqueteLocalPeriodistico(videoItem, tone);
  }

  const imagePart = multimodal && videoItem.thumb_url ? await fetchImageInlinePart(videoItem.thumb_url) : null;
  const prompt = buildEditorialPrompt(videoItem, tone, Boolean(imagePart));
  const models = ['gemini-3.5-flash-lite', 'gemini-3-flash-preview', 'gemini-flash-latest', 'gemini-2.5-flash'];

  for (const apiKey of geminiKeys) {
    for (const modelName of models) {
      try {
        const parts = [{ text: prompt }];
        if (imagePart) parts.push(imagePart);

        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts }],
            generationConfig: {
              temperature: 0.7,
              responseMimeType: 'application/json'
            }
          }),
          signal: AbortSignal.timeout(30000)
        });

        if (!response.ok) continue;
        const data = await response.json();
        const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!rawText) continue;

        const cleanedJson = rawText.trim().replace(/^```json\s*|\s*```$/gi, '');
        const parsed = JSON.parse(cleanedJson);
        if (parsed && parsed.title) {
          parsed.model_used = modelName;
          return normalizeEditorialPackage(parsed, {
            seed: videoItem.post_id || parsed.title,
            contextText: videoItem.clean_caption || ''
          });
        }
      } catch (err) {
        console.warn(`Telegram AI (${modelName}) fallback:`, err.message);
      }
    }
  }

  // Intentar Groq en texto si está configurado
  if (groqKeys.length > 0) {
    const groqModels = ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-20b', 'llama-3.3-70b-versatile'];
    for (const groqKey of groqKeys) {
      for (const modelId of groqModels) {
        try {
          const gRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${groqKey}`
            },
            body: JSON.stringify({
              model: modelId,
              messages: [{ role: 'user', content: prompt }],
              response_format: { type: 'json_object' }
            }),
            signal: AbortSignal.timeout(25000)
          });
          if (!gRes.ok) continue;
          const gData = await gRes.json();
          const raw = gData?.choices?.[0]?.message?.content;
          if (raw) {
            const parsed = JSON.parse(raw.trim().replace(/^```json\s*|\s*```$/gi, ''));
            if (parsed && parsed.title) {
              parsed.model_used = `groq:${modelId}`;
              return normalizeEditorialPackage(parsed, {
                seed: videoItem.post_id || parsed.title,
                contextText: videoItem.clean_caption || ''
              });
            }
          }
        } catch (e) {
          console.warn(`Groq (${modelId}) fallback en Telegram plugin:`, e.message);
        }
      }
    }
  }

  // Intentar Z.ai en texto si está configurado
  if (zaiKey) {
    try {
      const zRes = await fetch('https://api.z.ai/api/paas/v4/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${zaiKey}`
        },
        body: JSON.stringify({
          model: 'glm-5-turbo',
          messages: [{ role: 'user', content: prompt }],
          response_format: { type: 'json_object' }
        }),
        signal: AbortSignal.timeout(25000)
      });
      if (zRes.ok) {
        const zData = await zRes.json();
        const raw = zData?.choices?.[0]?.message?.content;
        if (raw) {
          const parsed = JSON.parse(raw.trim());
          if (parsed && parsed.title) {
            parsed.model_used = 'zai-glm-5-turbo';
            return normalizeEditorialPackage(parsed, {
              seed: videoItem.post_id || parsed.title,
              contextText: videoItem.clean_caption || ''
            });
          }
        }
      }
    } catch (e) {
      console.warn('Z.ai fallback en Telegram plugin:', e.message);
    }
  }

  return generarPaqueteLocalPeriodistico(videoItem, tone);
}

function runPythonScript(args) {
  const candidates = process.platform === 'win32' ? ['python', 'py', 'python3'] : ['python3', 'python'];
  return new Promise((resolve, reject) => {
    const tryNext = (idx) => {
      if (idx >= candidates.length) {
        return reject(new Error('No se encontró un ejecutable de Python con Pillow disponible.'));
      }
      execFile(candidates[idx], args, { timeout: 30000 }, (err, stdout, stderr) => {
        if (err) {
          if (err.code === 'ENOENT') {
            return tryNext(idx + 1);
          }
          return reject(new Error(stderr || stdout || err.message));
        }
        resolve(stdout);
      });
    };
    tryNext(0);
  });
}

/**
 * Sube un buffer de imagen a Catbox para obtener una URL permanente en entornos serverless (Vercel).
 */
async function subirBufferACatbox(buffer, fileName, mimeType = 'image/jpeg') {
  if (!buffer || buffer.length === 0) return '';
  try {
    const formData = new FormData();
    formData.append('reqtype', 'fileupload');
    const fileBlob = new Blob([buffer], { type: mimeType });
    formData.append('fileToUpload', fileBlob, fileName);

    const uploadRes = await fetch('https://catbox.moe/user/api.php', {
      method: 'POST',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      },
      body: formData,
      signal: AbortSignal.timeout(12000)
    });

    if (uploadRes.ok) {
      const fileUrl = (await uploadRes.text()).trim();
      if (fileUrl.startsWith('http')) {
        return fileUrl;
      }
    }
  } catch (err) {
    console.warn('Error al subir portada a Catbox:', err.message);
  }
  return '';
}

/**
 * Genera la portada HD 1280x720 usando Python Pillow (bin/tg_cover_helper.py).
 */
async function generarPortadaLocal(videoItem, newsPackage, options = {}) {
  const isServerless = Boolean(process.env.VERCEL);
  if (!isServerless) {
    ensureUploadsDir();
  }

  const safeSlug = String(videoItem.post_id || `tg_${Date.now()}`).replace(/[^A-Za-z0-9_-]/g, '_');
  const fileName = `tg_cover_${safeSlug}_${Date.now()}.jpg`;
  const outputPath = isServerless ? path.join(os.tmpdir(), fileName) : path.join(UPLOADS_DIR, fileName);
  const tempJsonPath = path.join(os.tmpdir(), `tg_cover_cfg_${safeSlug}_${Date.now()}.json`);

  const cfg = {
    thumb_source: videoItem.thumb_url || '',
    output_path: outputPath,
    hook_text: newsPackage.cover_hook || 'MIRA ESTE VIDEO VIRAL',
    badge_text: newsPackage.cover_badge || 'CURIOSIDADES',
    style: options.cover_style || 'viral_red',
    duration: videoItem.duration || '',
    show_play: options.cover_play_icon !== false
  };

  try {
    fs.writeFileSync(tempJsonPath, JSON.stringify(cfg, null, 2), 'utf-8');
    const stdout = await runPythonScript([COVER_SCRIPT_PATH, tempJsonPath]);
    const parsed = JSON.parse(stdout.trim());
    if (!parsed.ok || !fs.existsSync(outputPath)) {
      throw new Error(parsed.error || 'No se pudo generar la portada JPG.');
    }
    if (isServerless) {
      const buf = fs.readFileSync(outputPath);
      try { fs.unlinkSync(outputPath); } catch (e) { }
      const catboxUrl = await subirBufferACatbox(buf, fileName, 'image/jpeg');
      if (catboxUrl) return catboxUrl;
      throw new Error('No se pudo persistir la portada en Catbox en entorno serverless.');
    }
    return `/uploads/${fileName}`;
  } catch (err) {
    console.warn('Fallo generador Python Pillow, intentando persistir miniatura:', err.message);
    // Fallback: descargar la miniatura directamente a /uploads/ (local) o subirla a Catbox (serverless)
    if (videoItem.thumb_url && videoItem.thumb_url.startsWith('http')) {
      try {
        const res = await fetch(videoItem.thumb_url, { signal: AbortSignal.timeout(12000) });
        if (res.ok) {
          const buf = Buffer.from(await res.arrayBuffer());
          if (!isServerless) {
            try {
              fs.writeFileSync(outputPath, buf);
              return `/uploads/${fileName}`;
            } catch (writeErr) {
              console.warn('No se pudo guardar portada localmente, subiendo a Catbox:', writeErr.message);
            }
          }
          const catboxUrl = await subirBufferACatbox(buf, fileName, 'image/jpeg');
          if (catboxUrl) return catboxUrl;
        }
      } catch (e2) {
        // Ignorar
      }
    }
    if (videoItem.thumb_public_url || videoItem.thumb_url) {
      return videoItem.thumb_public_url || videoItem.thumb_url;
    }
    return '';
  } finally {
    try {
      if (fs.existsSync(tempJsonPath)) fs.unlinkSync(tempJsonPath);
    } catch (e) { }
  }
}

/**
 * Descarga el MP4 a public/uploads/ cuando está dentro del límite permitido (sin enlaces externos).
 */
async function descargarVideoLocal(videoItem, options = {}) {
  if (videoItem.local_video_url) {
    return videoItem.local_video_url;
  }

  const videoUrl = String(videoItem.video_url || '').trim();
  if (!videoUrl) return '';
  if (videoUrl.startsWith('/uploads/')) return videoUrl;

  ensureUploadsDir();
  const maxBytes = Math.max(5, parseInt(options.max_video_mb || 25, 10)) * 1024 * 1024;
  const safeSlug = String(videoItem.post_id || `tg_${Date.now()}`).replace(/[^A-Za-z0-9_-]/g, '_');
  const fileName = `tg_video_${safeSlug}.mp4`;
  const destPath = path.join(UPLOADS_DIR, fileName);

  // Si ya fue descargado previamente, reutilizarlo
  if (fs.existsSync(destPath) && fs.statSync(destPath).size > 1024) {
    return `/uploads/${fileName}`;
  }

  try {
    const headRes = await fetch(videoUrl, { method: 'HEAD', signal: AbortSignal.timeout(10000) });
    const contentLen = parseInt(headRes.headers.get('content-length') || '0', 10);
    if (contentLen > 0 && contentLen > maxBytes) {
      return videoUrl;
    }

    const res = await fetch(videoUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(45000)
    });
    if (!res.ok) return videoUrl;

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0 || buf.length > maxBytes) {
      return videoUrl;
    }

    fs.writeFileSync(destPath, buf);
    return `/uploads/${fileName}`;
  } catch (err) {
    console.warn('No se pudo descargar MP4 a local, usando stream directo en <video>:', err.message);
    return videoUrl;
  }
}

/**
 * Construye el HTML final de la noticia para el diario, garantizando CERO enlaces <a>.
 */
function construirContenidoNoticiaHtml(videoSrc, coverUrl, newsPackage) {
  const leadText = sanitizarTextoSinLinks(newsPackage.lead || '');
  const bodyHtml = sanitizarHtmlSinLinks(newsPackage.body_html || '');
  const funFact = sanitizarTextoSinLinks(newsPackage.fun_fact || '');
  const hashtags = Array.isArray(newsPackage.hashtags) ? newsPackage.hashtags : [];

  const leadHtml = leadText
    ? `<div class="tgvn-lead-box"><p>${escapeHtml(leadText)}</p></div>`
    : '';

  const posterAttr = coverUrl ? ` poster="${escapeHtml(coverUrl)}"` : '';
  const videoHtml = videoSrc
    ? `<div class="tgvn-video-stage"><video controls preload="metadata" playsinline${posterAttr} src="${escapeHtml(videoSrc)}"></video></div>`
    : '';

  const funFactHtml = funFact
    ? `<div class="tgvn-funfact-box"><strong>💡 Dato clave:</strong> ${escapeHtml(funFact)}</div>`
    : '';

  let hashtagsHtml = '';
  if (hashtags.length > 0) {
    const pills = hashtags.map((tag) => `<span class="tgvn-hashtag-pill">${escapeHtml(sanitizarTextoSinLinks(tag))}</span>`).join(' ');
    hashtagsHtml = `<div class="tgvn-hashtags"><span class="tgvn-hashtags-label">🏷️ Etiquetas:</span> ${pills}</div>`;
  }

  return `${leadHtml}\n${videoHtml}\n${bodyHtml}\n${funFactHtml}\n${hashtagsHtml}`.trim();
}

/**
 * Busca el ID de la categoría "Entretenimiento y Curiosidades" por defecto.
 */
function obtenerCategoriaEntretenimiento(db) {
  return new Promise((resolve, reject) => {
    db.get("SELECT * FROM categorias WHERE slug = 'entretenimiento-y-curiosidades' LIMIT 1", (err, row) => {
      if (err) return reject(err);
      if (row) return resolve(row);
      db.get("SELECT * FROM categorias WHERE LOWER(nombre) LIKE '%entretenimiento%' LIMIT 1", (err2, row2) => {
        if (err2) return reject(err2);
        resolve(row2 || { id: 8, nombre: 'Entretenimiento y Curiosidades', slug: 'entretenimiento-y-curiosidades' });
      });
    });
  });
}

function esUrlImagenPortadaValida(url) {
  const u = String(url || '').trim();
  if (!u || u.length < 8) return false;
  if (/^(undefined|null|none|false)$/i.test(u)) return false;
  if (u.startsWith('data:image/svg+xml') && u.length < 300) return false;
  return u.startsWith('/uploads/') || u.startsWith('http://') || u.startsWith('https://') || u.startsWith('data:image/');
}

function normalizarTituloNoticiaTg(titulo) {
  return normalizarSinAcentos(String(titulo || ''))
    .replace(/\(actualizado\)/gi, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function existeNoticiaPorOrigenOTitulo(db, postId, titulo) {
  const marker = `tg-video:${postId}`;
  const normTarget = normalizarTituloNoticiaTg(titulo);
  return new Promise((resolve) => {
    db.all('SELECT id, titulo, url_original FROM noticias', (err, rows) => {
      if (err || !Array.isArray(rows)) return resolve(false);
      const found = rows.some((r) => {
        if (postId && r.url_original === marker) return true;
        if (normTarget && normTarget.length >= 8 && normalizarTituloNoticiaTg(r.titulo) === normTarget) return true;
        return false;
      });
      resolve(found);
    });
  });
}

/**
 * Genera la vista previa en vivo de un canal o bot de Telegram (incluye portada 1280x720 y nota).
 */
async function previewCanalTelegram(params, db) {
  const channelInput = String(params.channel_input || '').trim();
  const botToken = String(params.bot_token || '').trim();
  const limit = Math.max(1, Math.min(10, parseInt(params.limit || 5, 10)));
  const selectedIndex = Math.max(0, parseInt(params.video_index || 0, 10));

  const scraped = await scrapearFuenteTelegram(channelInput, botToken, Math.max(limit, 6));
  const videos = scraped.videos || [];
  if (videos.length === 0) {
    throw new Error('No se encontraron videos aptos para todo público en esta fuente.');
  }

  // Elegir el video solicitado o el primero que tenga texto + miniatura
  let chosenIdx = selectedIndex < videos.length ? selectedIndex : 0;
  if (params.video_index === undefined) {
    const bestIdx = videos.findIndex((v) => v.thumb_url && v.clean_caption && v.clean_caption.length > 15);
    if (bestIdx >= 0) chosenIdx = bestIdx;
  }

  let chosenVideo = videos[chosenIdx];
  let newsPackage = await generarPaqueteEditorialNoticia(chosenVideo, params, db);

  // Si Gemini detectó contenido no apto visualmente en ese video, probar el siguiente apto
  if (!newsPackage.apto_todo_publico) {
    scraped.rejected_videos.push({
      post_id: chosenVideo.post_id,
      motivo: newsPackage.motivo_rechazo || 'Rechazado por moderación visual de IA',
      categoriaBloqueo: 'ia_moderacion'
    });
    const remaining = videos.filter((_, idx) => idx !== chosenIdx);
    if (remaining.length === 0) {
      throw new Error(`Video descartado por moderación IA: ${newsPackage.motivo_rechazo || 'No apto todo público'}.`);
    }
    chosenVideo = remaining[0];
    newsPackage = await generarPaqueteEditorialNoticia(chosenVideo, params, db);
    if (!newsPackage.apto_todo_publico) {
      throw new Error(`Los videos analizados fueron descartados por moderación IA: ${newsPackage.motivo_rechazo || 'No apto todo público'}.`);
    }
  }

  const coverUrl = await generarPortadaLocal(chosenVideo, newsPackage, params);

  return {
    channel: {
      title: scraped.channel_title,
      slug: scraped.channel_slug,
      subscribers: scraped.subscribers,
      total_found: videos.length,
      rejected_count: scraped.rejected_videos.length,
      rejected_reasons: scraped.rejected_videos.slice(0, 5)
    },
    video: chosenVideo,
    videos,
    news_package: newsPackage,
    cover_preview_url: coverUrl
  };
}

/**
 * Publica o guarda en borrador un video previsualizado dentro de la categoría Entretenimiento y Curiosidades.
 */
async function publicarNoticiaTelegram(payload, db) {
  const video = payload.video;
  const newsPackage = normalizeEditorialPackage(payload.news_package || {});
  if (!video || !video.post_id) {
    throw new Error('Faltan los datos del video scrapeado para publicar.');
  }

  // Revalidar filtro estricto sobre el video y el texto editado
  const evalVideo = evaluarVideoAptoTodoPublico(video);
  if (!evalVideo.apto) {
    throw new Error(`Publicación bloqueada: ${evalVideo.motivo}`);
  }
  const evalTexto = evaluarVideoAptoTodoPublico({
    raw_caption: `${newsPackage.title}\n${newsPackage.lead}\n${stripTags(newsPackage.body_html)}`,
    clean_caption: '',
    original_hashtags: newsPackage.hashtags
  });
  if (!evalTexto.apto) {
    throw new Error(`Publicación bloqueada por contenido prohibido en el texto: ${evalTexto.motivo}`);
  }

  let categoria = null;
  if (payload.categoria_id) {
    categoria = await new Promise((resolve) => {
      db.get('SELECT * FROM categorias WHERE id = ?', [parseInt(payload.categoria_id, 10)], (err, row) => resolve(row || null));
    });
  }
  if (!categoria) {
    categoria = await obtenerCategoriaEntretenimiento(db);
  }

  const duplicate = await existeNoticiaPorOrigenOTitulo(db, video.post_id, newsPackage.title);
  if (duplicate && !payload.allow_duplicate) {
    throw new Error('Este video ya fue importado anteriormente en el diario.');
  }

  let coverUrl = payload.cover_url || '';
  if (!coverUrl || !coverUrl.startsWith('/uploads/')) {
    coverUrl = await generarPortadaLocal(video, newsPackage, payload);
  }
  if (!esUrlImagenPortadaValida(coverUrl)) {
    throw new Error('La noticia no puede publicarse porque no cuenta con una imagen de portada válida.');
  }

  const localVideoSrc = await descargarVideoLocal(video, payload);
  const contenidoFinal = construirContenidoNoticiaHtml(localVideoSrc, coverUrl, newsPackage);

  const estado = payload.estado === 'borrador' ? 'borrador' : 'publicado';
  const autor = sanitizarTextoSinLinks(payload.autor || 'Redacción Pehuenia Online') || 'Redacción Pehuenia Online';
  const fecha = new Date().toISOString();
  const originMarker = `tg-video:${video.post_id}`;

  const insertedId = await new Promise((resolve, reject) => {
    db.run(
      `INSERT INTO noticias (titulo, contenido, copete, autor, fecha, categoria_id, imagen_url, estado, url_original)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        newsPackage.title,
        contenidoFinal,
        newsPackage.lead,
        autor,
        fecha,
        categoria.id,
        coverUrl,
        estado,
        originMarker
      ],
      function (err) {
        if (err) return reject(err);
        resolve(this.lastID);
      }
    );
  });

  return {
    id: insertedId,
    titulo: newsPackage.title,
    categoria_id: categoria.id,
    categoria_nombre: categoria.nombre,
    categoria_slug: categoria.slug,
    imagen_url: coverUrl,
    video_url: localVideoSrc,
    estado
  };
}

/**
 * Importa en lote hasta `limit` videos aptos de un canal o bot a Entretenimiento y Curiosidades.
 */
async function importarLoteTelegram(params, db) {
  const limit = Math.max(1, Math.min(10, parseInt(params.limit || params.limite_por_ejecucion || 3, 10)));
  const channelInput = String(params.channel_input || params.url_feed || '').trim();
  const botToken = String(params.bot_token || '').trim();

  const scraped = await scrapearFuenteTelegram(channelInput, botToken, limit);
  const videos = (scraped.videos || []).slice(0, limit);
  const categoria = params.categoria_id
    ? await new Promise((resolve) => db.get('SELECT * FROM categorias WHERE id = ?', [parseInt(params.categoria_id, 10)], (e, r) => resolve(r)))
    : null;
  const targetCategoria = categoria || (await obtenerCategoriaEntretenimiento(db));

  const imported = [];
  let skipped = 0;
  const rejected = [...(scraped.rejected_videos || [])];

  for (const video of videos) {
    const alreadyExists = await existeNoticiaPorOrigenOTitulo(db, video.post_id, '');
    if (alreadyExists) {
      skipped++;
      continue;
    }

    const newsPackage = await generarPaqueteEditorialNoticia(video, params, db);
    if (!newsPackage.apto_todo_publico) {
      rejected.push({
        post_id: video.post_id,
        motivo: newsPackage.motivo_rechazo || 'Rechazado por moderación IA',
        categoriaBloqueo: 'ia_moderacion'
      });
      continue;
    }

    const dupTitle = await existeNoticiaPorOrigenOTitulo(db, video.post_id, newsPackage.title);
    if (dupTitle) {
      skipped++;
      continue;
    }

    const coverUrl = await generarPortadaLocal(video, newsPackage, params);
    if (!esUrlImagenPortadaValida(coverUrl)) {
      rejected.push({
        post_id: video.post_id,
        motivo: 'Omitido por no tener imagen de portada válida.',
        categoriaBloqueo: 'sin_portada'
      });
      continue;
    }
    const localVideoSrc = await descargarVideoLocal(video, params);
    const contenidoFinal = construirContenidoNoticiaHtml(localVideoSrc, coverUrl, newsPackage);

    const estado = params.estado || (params.auto_publicar ? 'publicado' : 'publicado');
    const fecha = new Date().toISOString();
    const originMarker = `tg-video:${video.post_id}`;

    const newId = await new Promise((resolve, reject) => {
      db.run(
        `INSERT INTO noticias (titulo, contenido, copete, autor, fecha, categoria_id, imagen_url, estado, url_original)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          newsPackage.title,
          contenidoFinal,
          newsPackage.lead,
          'Redacción Pehuenia Online',
          fecha,
          targetCategoria.id,
          coverUrl,
          estado,
          originMarker
        ],
        function (err) {
          if (err) return reject(err);
          resolve(this.lastID);
        }
      );
    });

    imported.push({
      id: newId,
      titulo: newsPackage.title,
      imagen_url: coverUrl,
      estado
    });
  }

  return {
    channel_title: scraped.channel_title,
    channel_slug: scraped.channel_slug,
    categoria_nombre: targetCategoria.nombre,
    importados: imported.length,
    omitidos: skipped,
    rechazados: rejected.length,
    rechazos_detalle: rejected,
    noticias: imported
  };
}

/**
 * Determina si una campaña de la tabla `campanas` corresponde a una fuente de Telegram.
 */
function esFuenteTelegram(urlFeed) {
  const val = String(urlFeed || '').trim();
  if (!val) return false;
  return (
    val.startsWith('@') ||
    /^bot:\s*\d+:/i.test(val) ||
    /^\d{5,15}:[A-Za-z0-9_-]{20,}$/.test(val) ||
    /^(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me|telegram\.dog)\//i.test(val) ||
    /^tg:\/\//i.test(val)
  );
}

/**
 * Ejecuta una campaña guardada de Telegram (compatible con procesarCampana y cron en server.js).
 */
async function ejecutarCampanaTelegram(campana, db) {
  const feedClean = String(campana.url_feed || '').replace(/^tg:\/\//i, '').trim();
  const autoPublicar = campana.auto_publicar == 1 || campana.auto_publicar === true || campana.auto_publicar === '1';
  const autoReformular = campana.auto_reformular == 1 || campana.auto_reformular === true || campana.auto_reformular === '1';

  const result = await importarLoteTelegram(
    {
      channel_input: feedClean,
      categoria_id: campana.categoria_id,
      limit: campana.limite_por_ejecucion || 3,
      ai_enabled: autoReformular,
      estado: autoPublicar ? 'publicado' : 'borrador'
    },
    db
  );

  const ahora = new Date().toISOString();
  await new Promise((resolve) => {
    db.run('UPDATE campanas SET ultima_ejecucion = ? WHERE id = ?', [ahora, campana.id], () => resolve());
  });

  return {
    status: 'exito',
    importados: result.importados,
    omitidos: result.omitidos,
    rechazados: result.rechazados
  };
}

module.exports = {
  RECOMMENDED_CHANNELS,
  COVER_STYLES,
  TONE_OPTIONS,
  normalizarEntradaTelegram,
  limpiarCaptionSinLinks,
  evaluarVideoAptoTodoPublico,
  sanitizarTextoSinLinks,
  sanitizarHtmlSinLinks,
  generarCierreInteraccionLector,
  asegurarCierreOpinionEnBody,
  generarPaqueteLocalPeriodistico,
  scrapearFuenteTelegram,
  previewCanalTelegram,
  publicarNoticiaTelegram,
  importarLoteTelegram,
  esFuenteTelegram,
  ejecutarCampanaTelegram,
  obtenerCategoriaEntretenimiento
};
