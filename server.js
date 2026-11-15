const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const Parser = require('rss-parser');
const cheerio = require('cheerio');
const cron = require('node-cron');
const db = require('./db');
const telegramPlugin = require('./telegramVideoPlugin');

const app = express();
const PORT = process.env.PORT || 3001;
const parser = new Parser(); // Sin límite de espera de red para soportar servidores lentos y dar tiempo de carga completo

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ limit: '10mb', extended: true }));

// Configuración de cabeceras de caché: APIs públicas con caché CDN/navegador, Admin sin caché
app.use('/api', (req, res, next) => {
  if (req.path.startsWith('/admin')) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
  } else {
    // Permitir a navegadores y CDN de Vercel almacenar en caché respuestas durante 60s/180s
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=180, stale-while-revalidate=300');
  }
  next();
});
// Servir archivos estáticos del frontend
app.use(express.static(path.join(__dirname, 'public')));

// Almacén de tareas cron activas para poder cancelarlas/reiniciarlas
const cronTasks = {};

// Caché en memoria para configuraciones de categorías y publicidades en la nube (evitando latencia)
let cachedCategoriasConfig = null;
let cachedCategoriasConfigTime = 0;
let cachedPublicidadesConfig = null;
let cachedPublicidadesConfigTime = 0;
const CACHE_TTL_MS = 60000; // 60 segundos


// ==========================================
// MOTOR DE REFORMULACIÓN (INTEGRACIÓN IA)
// ==========================================

async function reformularNoticia(tituloOriginal, contenidoOriginal, apiKeys = [], zaiKey = '', intento = 1, forceZai = false, keyIndex = 0) {
  const systemPrompt = `Eres un redactor de noticias profesional para el diario Pehuenia Online. Tu tarea es:
1. Cambiar el título por uno más atractivo, limpio y moderno (estilo periodístico impecable, aplicando principios de curiosidad-contraste, evitando clickbait genérico).
2. Reformular el desarrollo de la noticia para que sea más clara, fluida y con una redacción periodística elegante. El contenido devuelto en el campo "contenido" debe estar estructurado en párrafos envueltos en etiquetas HTML <p>...</p> para mantener el formato y separación adecuados.
3. EVITAR AI-isms (palabras cliché de IA como "pivotal", "robusto", "testamento a", "adentrarse", "apasionante", "comenzar un viaje", etc.). Usa un tono natural y humano.
4. IMPORTANTISIMO: No inventes NINGÚN dato, cifra, nombre de persona, fecha, locación o hecho. Debes ceñirte única y estrictamente a la información que aparece en la noticia original. Prohibido inventar o alucinar datos.
5. LONGITUD MÁXIMA: Si la noticia original es muy extensa, la reformulación redactada en el campo "contenido" NO debe superar las 900 palabras ni los 6.000 caracteres (incluyendo espacios) para lograr un balance óptimo entre profundidad de la información y agilidad de lectura.

Devuelve la respuesta en formato JSON estructurado exactamente así:
{
  "titulo": "Nuevo título reformulado",
  "contenido": "Cuerpo de la noticia reformulado..."
}`;

  const keysArray = Array.isArray(apiKeys) ? apiKeys : (apiKeys ? [apiKeys] : []);
  const currentGeminiKey = keysArray[keyIndex] || '';

  if (!currentGeminiKey && !zaiKey) {
    // Si no hay API Key configurada, realizamos una reformulación "mock" inteligente a nivel local
    console.log('API Keys no configuradas. Usando reformulador simulado local.');
    
    // Crear un título alternativo sutil
    let nuevoTitulo = tituloOriginal;
    if (!tituloOriginal.includes('(Actualizado)')) {
      nuevoTitulo = `${tituloOriginal} (Actualizado)`;
    }
    
    // Reformulación simulada local que conserva todo el desarrollo HTML completo
    let nuevoContenido = contenidoOriginal;
    try {
      const $ = cheerio.load(contenidoOriginal);
      const firstParagraph = $('p').first();
      
      if (firstParagraph.length) {
        const text = firstParagraph.html();
        if (!text.includes('Villa Pehuenia.')) {
          firstParagraph.html(`<strong>Villa Pehuenia.</strong> ${text}`);
        }
        nuevoContenido = $.html();
      } else {
        // Fallback si no hay párrafos p
        nuevoContenido = `<p><strong>Villa Pehuenia.</strong> </p>${contenidoOriginal}`;
      }
    } catch (e) {
      console.error('Error al inyectar localización en el mock local:', e);
      nuevoContenido = contenidoOriginal;
    }

    return {
      titulo: nuevoTitulo,
      contenido: nuevoContenido
    };
  }

  // 1. Intentar con Z.ai si forceZai es true o si no tenemos Gemini keys pero sí zaiKey
  if (forceZai || (!currentGeminiKey && zaiKey)) {
    try {
      console.log(`Intentando reformulación usando la API de Z.ai (modelo glm-5-turbo)...`);
      const response = await fetch('https://api.z.ai/api/paas/v4/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${zaiKey}`
        },
        body: JSON.stringify({
          model: 'glm-5-turbo',
          messages: [{
            role: 'user',
            content: `${systemPrompt}\n\nNoticia Original:\nTítulo: ${tituloOriginal}\nContenido: ${contenidoOriginal}`
          }],
          response_format: { type: "json_object" }
        })
      });

      if (response.status === 429) {
        if (intento <= 3) {
          const delay = intento * 5000; // 5s, 10s, 15s
          console.warn(`Límite de cuota Z.ai alcanzado (429). Reintentando intento ${intento}/3 en ${delay/1000}s...`);
          await new Promise(res => setTimeout(res, delay));
          return reformularNoticia(tituloOriginal, contenidoOriginal, keysArray, zaiKey, intento + 1, true, keyIndex);
        }
      }

      if (!response.ok) {
        throw new Error(`API de Z.ai retornó estado: ${response.status}`);
      }

      const data = await response.json();
      if (!data.choices || !data.choices[0] || !data.choices[0].message) {
        throw new Error(`Estructura de respuesta inesperada en Z.ai`);
      }
      const responseText = data.choices[0].message.content;
      const result = JSON.parse(responseText.trim());
      return {
        titulo: result.titulo || tituloOriginal,
        contenido: result.contenido || contenidoOriginal
      };
    } catch (zaiError) {
      console.error('Error al reformular con Z.ai:', zaiError.message);
      return {
        titulo: tituloOriginal,
        contenido: contenidoOriginal,
        error: zaiError.message
      };
    }
  }

  // 2. Intentar con Gemini por defecto
  try {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${currentGeminiKey}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        contents: [{
          parts: [{
            text: `${systemPrompt}\n\nNoticia Original:\nTítulo: ${tituloOriginal}\nContenido: ${contenidoOriginal}`
          }]
        }],
        generationConfig: {
          responseMimeType: "application/json"
        }
      })
    });

    if (response.status === 429) {
      if (intento <= 3) {
        const delay = intento * 6000; // 6s, 12s, 18s
        console.warn(`Límite de cuota Gemini (clave #${keyIndex + 1}) alcanzado (429) para "${tituloOriginal}". Reintentando intento ${intento}/3 en ${delay/1000}s...`);
        await new Promise(res => setTimeout(res, delay));
        return reformularNoticia(tituloOriginal, contenidoOriginal, keysArray, zaiKey, intento + 1, false, keyIndex);
      }
      
      // Si agotamos los intentos de esta clave y hay más claves Gemini, rotamos a la siguiente
      if (keyIndex + 1 < keysArray.length) {
        console.warn(`Clave de Gemini #${keyIndex + 1} agotada por cuota. Rotando a la clave #${keyIndex + 2}...`);
        return reformularNoticia(tituloOriginal, contenidoOriginal, keysArray, zaiKey, 1, false, keyIndex + 1);
      }
      
      // Si agotamos todas las claves de Gemini y tenemos zaiKey, rotamos a Z.ai
      if (zaiKey) {
        console.warn(`Todas las claves de Gemini agotadas. Rotando a la API de Z.ai...`);
        return reformularNoticia(tituloOriginal, contenidoOriginal, keysArray, zaiKey, 1, true, 0);
      }
    }

    if (!response.ok) {
      throw new Error(`API de Gemini retornó estado: ${response.status}`);
    }

    const data = await response.json();
    const responseText = data.candidates[0].content.parts[0].text;
    const result = JSON.parse(responseText.trim());
    return {
      titulo: result.titulo || tituloOriginal,
      contenido: result.contenido || contenidoOriginal
    };
  } catch (error) {
    console.error(`Error al reformular con Gemini (clave #${keyIndex + 1}):`, error.message);
    
    // Rotar a la siguiente clave si hay disponibles
    if (keyIndex + 1 < keysArray.length) {
      console.warn(`Rotando a la siguiente clave de Gemini (#${keyIndex + 2})...`);
      return reformularNoticia(tituloOriginal, contenidoOriginal, keysArray, zaiKey, 1, false, keyIndex + 1);
    }
    
    // Si no quedan claves de Gemini y tenemos zaiKey, rotamos a Z.ai
    if (zaiKey) {
      console.warn(`Rotando a la API de Z.ai tras error de Gemini...`);
      return reformularNoticia(tituloOriginal, contenidoOriginal, keysArray, zaiKey, 1, true, 0);
    }
    
    return {
      titulo: tituloOriginal,
      contenido: contenidoOriginal,
      error: error.message
    };
  }
}

// Helper para truncar el HTML respetando los límites de palabras y caracteres sin romper etiquetas HTML
function truncarHtml(html, maxPalabras, maxCaracteres) {
  if (!html) return '';
  const cheerio = require('cheerio');
  const $ = cheerio.load(html);
  
  let palabrasTotales = 0;
  let caracteresTotales = 0;
  let limiteAlcanzado = false;
  
  $('body').children().each((i, el) => {
    if (limiteAlcanzado) {
      $(el).remove();
      return;
    }
    
    const text = $(el).text().trim();
    if (!text) return;
    
    const palabras = text.split(/\s+/).filter(Boolean);
    
    if (palabrasTotales + palabras.length > maxPalabras || caracteresTotales + text.length > maxCaracteres) {
      const palabrasDisponibles = maxPalabras - palabrasTotales;
      const caracteresDisponibles = maxCaracteres - caracteresTotales;
      
      let nuevoTexto = '';
      if (palabrasDisponibles > 0 && palabras.length > 0) {
        nuevoTexto = palabras.slice(0, palabrasDisponibles).join(' ') + '...';
      } else {
        nuevoTexto = text.slice(0, Math.max(0, caracteresDisponibles)) + '...';
      }
      
      $(el).text(nuevoTexto);
      limiteAlcanzado = true;
    } else {
      palabrasTotales += palabras.length;
      caracteresTotales += text.length;
    }
  });
  
  return $('body').html() || html;
}

// Helper para resolver URLs relativas a absolutas usando URL base
function resolverUrlAbsoluta(urlRelativa, urlPagina) {
  if (!urlRelativa) return '';
  if (urlRelativa.startsWith('http://') || urlRelativa.startsWith('https://')) {
    return urlRelativa;
  }
  if (urlRelativa.startsWith('//')) {
    return 'https:' + urlRelativa;
  }
  try {
    return new URL(urlRelativa, urlPagina).href;
  } catch (e) {
    return urlRelativa;
  }
}

// Helper para optimizar y reducir el peso de imágenes externas usando wsrv.nl (CDN gratuito de compresión y WebP)
function optimizarUrlImagen(url) {
  if (!url) return '';
  // Si es una imagen local (/uploads/) o ya está optimizada con wsrv.nl, no la modificamos
  if (url.startsWith('/uploads/') || url.includes('wsrv.nl')) {
    return url;
  }
  // Si es una imagen de vidanimal.org.ar, no la pasamos por el proxy wsrv.nl (bloquean proxies y da 404)
  if (url.includes('vidanimal.org.ar')) {
    return url;
  }
  if (url.startsWith('http://') || url.startsWith('https://')) {
    // Redimensionar a un ancho máximo de 1000px y convertir a WebP con calidad del 80%
    return `https://wsrv.nl/?url=${encodeURIComponent(url)}&w=1000&output=webp&q=80`;
  }
  return url;
}

// ==========================================
// SCRAPER Y PROCESADOR DE FEEDS (WPeMatico-style)
// ==========================================

async function procesarCampana(campanaId) {
  return new Promise((resolve, reject) => {
    db.get('SELECT c.*, cat.nombre as categoria_nombre FROM campanas c JOIN categorias cat ON c.categoria_id = cat.id WHERE c.id = ?', [campanaId], async (err, campana) => {
      if (err || !campana) {
        console.error(`Campaña ${campanaId} no encontrada.`);
        return reject(err || new Error('Campaña no encontrada'));
      }

      if (campana.estado === 'pausada') {
        console.log(`La campaña "${campana.nombre}" está pausada.`);
        return resolve({ status: 'pausada' });
      }

      console.log(`Ejecutando campaña: "${campana.nombre}" (Feed: ${campana.url_feed})`);

      try {
        if (telegramPlugin.esFuenteTelegram(campana.url_feed)) {
          const tgResult = await telegramPlugin.ejecutarCampanaTelegram(campana, db);
          purgarNoticiasAntiguas(5);
          console.log(
            `Campaña Telegram "${campana.nombre}" finalizada. Importados: ${tgResult.importados}, omitidos: ${tgResult.omitidos}, rechazados: ${tgResult.rechazados}`
          );
          return resolve(tgResult);
        }

        // Obtener la API key de Gemini y Z.ai para ver si podemos reformular
        const [apiKeyRow, zaiKeyRow] = await Promise.all([
          new Promise((res) => {
            db.get("SELECT valor FROM configuraciones WHERE clave = 'gemini_api_key'", (err, row) => res(row));
          }),
          new Promise((res) => {
            db.get("SELECT valor FROM configuraciones WHERE clave = 'zai_api_key'", (err, row) => res(row));
          })
        ]);
        const apiKeys = apiKeyRow && apiKeyRow.valor ? apiKeyRow.valor.split(',').map(k => k.trim()).filter(Boolean) : [];
        const zaiKey = zaiKeyRow ? zaiKeyRow.valor : '';

        // Parsear el feed RSS (con fallback a proxy si falla por bloqueo de IP/firewall, o detección de página HTML para raspado directo)
        let feed;
        let esPaginaHtml = false;
        
        try {
          // Si la URL no parece un feed tradicional, la tratamos como HTML directamente
          if (!campana.url_feed.includes('/feed') && !campana.url_feed.includes('rss') && !campana.url_feed.endsWith('.xml')) {
            esPaginaHtml = true;
          } else {
            feed = await parser.parseURL(campana.url_feed);
          }
        } catch (parserErr) {
          console.warn(`Error al parsear como RSS feed (${campana.url_feed}), probando detección como página HTML...`);
          esPaginaHtml = true;
        }

        if (esPaginaHtml) {
          try {
            console.log(`Raspando lista de artículos desde página HTML: ${campana.url_feed}`);
            let responsePage = await fetch(campana.url_feed, {
              headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36'
              },
              signal: AbortSignal.timeout(15000)
            });

            if (responsePage.status !== 200) {
              console.warn(`Llamada inicial a feed HTML falló con estado ${responsePage.status}. Intentando sin cabeceras...`);
              responsePage = await fetch(campana.url_feed, {
                signal: AbortSignal.timeout(15000)
              });
            }

            if (!responsePage.ok || responsePage.status !== 200) {
              throw new Error(`HTTP ${responsePage.status}`);
            }
            const htmlText = await responsePage.text();
            const $html = cheerio.load(htmlText);
            
            const enlacesEncontrados = [];
            $html('article a, h1 a, h2 a, h3 a, h4 a, .post-title a, .entry-title a, .card a, .noticia a, .c-news-card a, .c-news-list a').each((i, el) => {
              const href = $html(el).attr('href');
              const titulo = $html(el).text().trim();
              
              if (href && titulo && titulo.length > 15 && !href.includes('/category/') && !href.includes('/tag/') && !href.includes('/autor/')) {
                const urlAbsoluta = resolverUrlAbsoluta(href, campana.url_feed);
                if (!enlacesEncontrados.some(l => l.url === urlAbsoluta)) {
                  enlacesEncontrados.push({ url: urlAbsoluta, title: titulo });
                }
              }
            });

            if (enlacesEncontrados.length === 0) {
              throw new Error('No se encontraron artículos/enlaces en la página HTML.');
            }

            console.log(`Se detectaron ${enlacesEncontrados.length} artículos en la página HTML.`);
            feed = {
              title: $html('title').first().text().trim() || 'Página HTML Raspada',
              link: campana.url_feed,
              description: '',
              items: enlacesEncontrados.map(l => ({
                title: l.title,
                link: l.url,
                pubDate: new Date().toISOString(),
                content: '',
                'content:encoded': '',
                contentSnippet: ''
              }))
            };
          } catch (htmlErr) {
            console.error(`Error al raspar página HTML (${campana.url_feed}):`, htmlErr.message);
            // Intentar fallback tradicional como última opción
            try {
              feed = await parser.parseURL(campana.url_feed);
            } catch (fallbackErr) {
              console.warn(`Error al conectar con ${campana.url_feed} directamente, intentando fallback vía rss2json...`);
              try {
                const proxyRes = await fetch(`https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(campana.url_feed)}`);
                if (proxyRes.ok) {
                  const data = await proxyRes.json();
                  if (data && data.status === 'ok') {
                    feed = {
                      title: data.feed.title,
                      link: data.feed.link,
                      description: data.feed.description,
                      items: data.items.map(item => ({
                        title: item.title,
                        link: item.link,
                        pubDate: item.pubDate,
                        content: item.content || item.description || '',
                        'content:encoded': item.content || '',
                        enclosure: item.enclosure && item.enclosure.link ? { url: item.enclosure.link, type: item.enclosure.type } : null
                      }))
                    };
                  } else {
                    throw new Error(data.message || 'Formato de respuesta inválido');
                  }
                } else {
                  throw new Error(`HTTP ${proxyRes.status}`);
                }
              } catch (proxyErr) {
                console.error(`Fallback de proxy falló para ${campana.url_feed}:`, proxyErr.message);
                throw fallbackErr;
              }
            }
          }
        }
        let itemsAProcesar = feed.items.slice(0, campana.limite_por_ejecucion);
        let importados = 0;

        for (const item of itemsAProcesar) {
          try {
            // Omitir noticias de necrológicas, sepelios, obituarios o último adiós
            const tituloLower = (item.title || '').toLowerCase();
            const linkLower = (item.link || '').toLowerCase();
            if (
              tituloLower.includes('necrologica') || 
              tituloLower.includes('necrológica') || 
              tituloLower.includes('sepelio') || 
              tituloLower.includes('ultimo adios') || 
              tituloLower.includes('último adiós') || 
              tituloLower.includes('obituario') ||
              (tituloLower.includes('calf') && (tituloLower.includes('sepelio') || tituloLower.includes('funebre') || tituloLower.includes('fúnebre') || tituloLower.includes('fallecido'))) ||
              linkLower.includes('necrologica') || 
              linkLower.includes('necrológica') || 
              linkLower.includes('sepelio') || 
              linkLower.includes('ultimo-adios') || 
              linkLower.includes('obituario') ||
              (linkLower.includes('calf') && (linkLower.includes('sepelio') || linkLower.includes('funebre') || linkLower.includes('fallecido')))
            ) {
              console.log(`Omitiendo artículo de necrológicas/sepelio/último adiós detectado: "${item.title}"`);
              continue;
            }

            // Omitir noticias de lotería, quiniela y sorteos
            if (
              tituloLower.includes('loteria') || 
              tituloLower.includes('lotería') || 
              tituloLower.includes('quiniela') || 
              tituloLower.includes('sorteo de hoy') ||
              linkLower.includes('loteria') || 
              linkLower.includes('lotería') || 
              linkLower.includes('quiniela') ||
              linkLower.includes('sorteo-de-hoy')
            ) {
              console.log(`Omitiendo artículo de lotería/quiniela detectado: "${item.title}"`);
              continue;
            }

            // Verificar si ya existe por URL original
            const existe = await new Promise((res) => {
              db.get('SELECT id FROM noticias WHERE url_original = ? OR titulo = ?', [item.link, item.title], (err, row) => res(row));
            });

            if (existe) {
              continue; // Saltar si ya existe
            }

            // Obtener el contenido original completo de content:encoded o content
            let contenidoOriginal = item['content:encoded'] || item.content || item.contentSnippet || '';

            // Helper para validar si un enlace es una imagen (e ignorar audios .mp3 u otros adjuntos)
            const esImagenValida = (url, type) => {
              if (!url) return false;
              if (type && (type.startsWith('audio/') || type.startsWith('video/'))) return false;
              
              if (url.includes('espncdn.com/combiner/i') || url.includes('/combiner/i')) {
                return true;
              }
              
              const urlDecoded = decodeURIComponent(url);
              const ext = urlDecoded.split('?')[0].split('.').pop().toLowerCase();
              if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg', 'bmp'].includes(ext)) return true;
              
              for (const possibleExt of ['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg', 'bmp']) {
                if (urlDecoded.toLowerCase().includes('.' + possibleExt)) {
                  return true;
                }
              }
              
              return !!(type && type.startsWith('image/'));
            };

            // Extraer imagen destacada (del feed o del primer <img> del contenido)
            let imagenUrl = '';
            const checkMediaItem = (m) => {
              if (!m) return null;
              if (m.$ && m.$.url && esImagenValida(m.$.url, m.$.type || m.$.medium)) return m.$.url;
              if (m.url && esImagenValida(m.url, m.type || m.medium)) return m.url;
              return null;
            };

            if (item.enclosure && item.enclosure.url && esImagenValida(item.enclosure.url, item.enclosure.type)) {
              imagenUrl = item.enclosure.url;
            } else if (item.mediaContent && item.mediaContent.url && esImagenValida(item.mediaContent.url, item.mediaContent.type)) {
              imagenUrl = item.mediaContent.url;
            } else if (item['media:content']) {
              if (Array.isArray(item['media:content'])) {
                for (const m of item['media:content']) {
                  const url = checkMediaItem(m);
                  if (url) { imagenUrl = url; break; }
                }
              } else {
                imagenUrl = checkMediaItem(item['media:content']) || '';
              }
            }

            if (!imagenUrl && item['media:thumbnail']) {
              if (Array.isArray(item['media:thumbnail'])) {
                for (const m of item['media:thumbnail']) {
                  const url = checkMediaItem(m);
                  if (url) { imagenUrl = url; break; }
                }
              } else {
                imagenUrl = checkMediaItem(item['media:thumbnail']) || '';
              }
            }

            if (!imagenUrl && item.image && item.image.url) {
              imagenUrl = item.image.url;
            }

            if (!imagenUrl && contenidoOriginal) {
              // Intentar buscar la primera etiqueta <img> en el contenido con cheerio
              try {
                const $ = cheerio.load(contenidoOriginal);
                const firstImg = $('img').first();
                if (firstImg.length) {
                  const src = firstImg.attr('src');
                  // Evitar usar SVG placeholders
                  if (src && !src.startsWith('data:image/')) {
                    imagenUrl = src;
                    firstImg.remove();
                    contenidoOriginal = $.html();
                  } else {
                    // Si es un placeholder SVG, buscar si tiene atributos lazy-load
                    const lazySrc = firstImg.attr('data-lazy-src') || firstImg.attr('data-src') || firstImg.attr('data-original');
                    if (lazySrc) {
                      imagenUrl = lazySrc;
                      firstImg.remove();
                      contenidoOriginal = $.html();
                    }
                  }
                }
              } catch (imgErr) {
                console.error('Error al extraer imagen con Cheerio:', imgErr);
              }
            }

            // Fallback robusto y extracción de contenido: si no hay imagen destacada o si el contenido es insuficiente/muy corto (ej. solo contiene la figura/foto, la leyenda "sigue leyendo..." o viñetas cortas)
            const contentTextClean = (contenidoOriginal || '').replace(/<[^>]*>/g, '').trim();
            const esLista = (contenidoOriginal || '').trim().startsWith('<ul') || 
                            (contenidoOriginal || '').trim().startsWith('<ol') || 
                            (contenidoOriginal || '').includes('<li>');
            const esIncompleto = (contenidoOriginal || '').includes("class='more'") || 
                                 (contenidoOriginal || '').includes('class="more"') ||
                                 contentTextClean.toLowerCase().includes('sigue leyendo') || 
                                 contentTextClean.toLowerCase().includes('leer más') || 
                                 contentTextClean.toLowerCase().includes('leer mas') || 
                                 contentTextClean.endsWith('...') || 
                                 contentTextClean.endsWith('…');
            const tieneContenidoSuficiente = contenidoOriginal && contentTextClean.length > 400 && !esIncompleto && !esLista;
            if ((!imagenUrl || !tieneContenidoSuficiente) && item.link) {
              try {
                console.log(`Buscando imagen/contenido en la web original: ${item.link}`);
                let responsePage = await fetch(item.link, {
                  headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36'
                  },
                  signal: AbortSignal.timeout(10000)
                });
                
                if (responsePage.status !== 200) {
                  console.warn(`Llamada inicial al artículo falló con estado ${responsePage.status}. Intentando sin cabeceras...`);
                  responsePage = await fetch(item.link, {
                    signal: AbortSignal.timeout(10000)
                  });
                }
                
                if (!responsePage.ok || responsePage.status !== 200) {
                  throw new Error(`HTTP ${responsePage.status}`);
                }
                
                const htmlPage = await responsePage.text();
                const $page = cheerio.load(htmlPage);

                // Intentar obtener el título completo si el original está incompleto o truncado
                let scrapedTitle = $page('meta[property="og:title"]').attr('content') 
                  || $page('meta[name="twitter:title"]').attr('content')
                  || $page('title').text().replace(/\s*-\s*ESPN\s*$/i, '').trim();

                if (scrapedTitle && (item.title.endsWith('...') || item.title.endsWith('…') || item.title.length < scrapedTitle.length - 5)) {
                  console.log(`Título original incompleto o cortado ("${item.title}"). Reemplazado por el de la web: "${scrapedTitle}"`);
                  item.title = scrapedTitle;
                }
                
                // 1. Si no tenemos imagen destacada, intentamos extraerla
                if (!imagenUrl) {
                  let scrapedImg = $page('meta[property="og:image"]').attr('content') 
                    || $page('meta[name="twitter:image"]').attr('content');
                    
                  if (!scrapedImg) {
                    const wpPostImg = $page('.wp-post-image').first();
                    if (wpPostImg.length) {
                      scrapedImg = wpPostImg.attr('data-lazy-src') 
                        || wpPostImg.attr('data-src') 
                        || wpPostImg.attr('data-original') 
                        || wpPostImg.attr('src');
                    }
                  }
                  
                  if (!scrapedImg) {
                    const firstArtImg = $page('article img').first();
                    if (firstArtImg.length) {
                      scrapedImg = firstArtImg.attr('data-lazy-src') 
                        || firstArtImg.attr('data-src') 
                        || firstArtImg.attr('data-original') 
                        || firstArtImg.attr('src');
                    }
                  }
                  
                  if (scrapedImg && esImagenValida(scrapedImg)) {
                    imagenUrl = scrapedImg;
                    console.log(`Imagen destacada recuperada en web original: ${imagenUrl}`);
                  } else {
                    throw new Error('Imagen no encontrada o inválida en raspado directo');
                  }
                }

                // 2. Si no tenemos contenido suficiente, intentamos extraerlo
                if (!tieneContenidoSuficiente) {
                  let bodyHtml = '';
                  const bodySelectors = [
                    '#cuerpo',
                    '.article-body',
                    '.StoryTextContainer',
                    '.ms-article-content',
                    '.entry-content', 
                    '.post-content', 
                    '.entry-body', 
                    '.post-body', 
                    '.noticia-contenido', 
                    '.contenido', 
                    '.cuerpo-noticia', 
                    '.cuerpo', 
                    '.nota-contenido', 
                    '.nota', 
                    '.newsfull__body', 
                    'article', 
                    '.content'
                  ];
                  for (const selector of bodySelectors) {
                    const element = $page(selector).first();
                    if (element.length && element.text().trim().length > 100) {
                      bodyHtml = element.html();
                      break;
                    }
                  }
                  if (bodyHtml) {
                    contenidoOriginal = bodyHtml;
                    console.log(`Cuerpo del artículo extraído con éxito de la web original (${item.link})`);
                  }
                }
              } catch (scrapeErr) {
                console.warn(`Error al raspar directamente de ${item.link} (${scrapeErr.message}). Intentando vía Google Translate Proxy...`);
                try {
                  const proxyUrl = `https://translate.google.com/translate?sl=es&tl=en&u=${encodeURIComponent(item.link)}`;
                  let responsePage = await fetch(proxyUrl, {
                    headers: {
                      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36'
                    },
                    signal: AbortSignal.timeout(15000)
                  });

                  if (responsePage.status !== 200) {
                    console.warn(`Llamada proxy falló con estado ${responsePage.status}. Intentando sin cabeceras...`);
                    responsePage = await fetch(proxyUrl, {
                      signal: AbortSignal.timeout(15000)
                    });
                  }

                  if (responsePage.ok) {
                    const htmlPage = await responsePage.text();
                    const $page = cheerio.load(htmlPage);

                    // Intentar obtener el título completo si el original está incompleto o truncado
                    let scrapedTitle = $page('meta[property="og:title"]').attr('content') 
                      || $page('meta[name="twitter:title"]').attr('content')
                      || $page('title').text().replace(/\s*-\s*ESPN\s*$/i, '').trim();

                    if (scrapedTitle && (item.title.endsWith('...') || item.title.endsWith('…') || item.title.length < scrapedTitle.length - 5)) {
                      console.log(`Título original incompleto o cortado ("${item.title}") vía proxy. Reemplazado por: "${scrapedTitle}"`);
                      item.title = scrapedTitle;
                    }

                    // 1. Si falta la imagen, buscarla vía proxy
                    if (!imagenUrl) {
                      let scrapedImg = $page('meta[property="og:image"]').attr('content') 
                        || $page('meta[name="twitter:image"]').attr('content')
                        || $page('meta[property="twitter:image"]').attr('content');
                        
                      if (!scrapedImg) {
                        const wpPostImg = $page('.wp-post-image').first();
                        if (wpPostImg.length) {
                          scrapedImg = wpPostImg.attr('data-lazy-src') 
                            || wpPostImg.attr('data-src') 
                            || wpPostImg.attr('data-original') 
                            || wpPostImg.attr('src');
                        }
                      }
                      
                      if (scrapedImg && esImagenValida(scrapedImg)) {
                        imagenUrl = scrapedImg;
                        console.log(`Imagen destacada recuperada vía Google Translate Proxy: ${imagenUrl}`);
                      }
                    }

                    // 2. Si el contenido sigue siendo insuficiente, extraer el desarrollo
                    if (!tieneContenidoSuficiente) {
                      let bodyHtml = '';
                      const bodySelectors = [
                        '#cuerpo',
                        '.article-body',
                        '.StoryTextContainer',
                        '.ms-article-content',
                        '.entry-content', 
                        '.post-content', 
                        '.entry-body', 
                        '.post-body', 
                        '.noticia-contenido', 
                        '.contenido', 
                        '.cuerpo-noticia', 
                        '.cuerpo', 
                        '.nota-contenido', 
                        '.nota', 
                        '.newsfull__body', 
                        'article', 
                        '.content'
                      ];
                      for (const selector of bodySelectors) {
                        const element = $page(selector).first();
                        if (element.length && element.text().trim().length > 100) {
                          bodyHtml = element.html();
                          break;
                        }
                      }
                      if (bodyHtml) {
                        contenidoOriginal = bodyHtml;
                        console.log(`Cuerpo del artículo extraído con éxito vía Google Translate Proxy (${item.link})`);
                      }
                    }
                  }
                } catch (proxyScrapeErr) {
                  console.error(`Error al raspar vía Google Translate Proxy (${item.link}):`, proxyScrapeErr.message);
                }
              }
            }

            // Quitar scripts, publicidades, imágenes y enlaces del contenido para mantenerlo limpio
            if (contenidoOriginal) {
              try {
                const $ = cheerio.load(contenidoOriginal);
                
                // 1. Quitar scripts, iframes y elementos secundarios no narrativos (asides)
                $('script').remove();
                $('iframe').remove();
                $('aside').remove(); // Quitar elementos flotantes de recomendación, widgets y tablas anexas
                
                // 2. Quitar anuncios, widgets comunes, bloques de compartir, etiquetas, firmas, metadatos de autor y bloques de productos/compra (ej. Tiendanimal)
                $('ins.adsbygoogle, .ads, .publicidad, .anuncio, .advertisement, .sharedaddy, .social-share, .jp-relatedposts, .newsfull__share, .newsfull__tags, .wp-block-lazyblock-leer-mas, .tags, .relacionadas, .related-posts, .tag-links, .tags-links, .entry-tags, .post-tags, .news-tags, .post-related, .related-posts-container, .ms-apb, .ms-ap, .ad-calc-data, [data-msnt-label="Publicidad"], [class*="ms-apb"], [class*="ms-ap"], msnt-survey-promo, msnt-comments-promo, section[data-widget="image"], section.relatedContent, section[data-widget="related-content"], msnt-driver-rating-widget-skeleton, msnt-driver-rating-widget, .outstream_partner, #ms-piano_article-prebanner, .related-container, .Newsletter, .sponsorHead, .inner-card-m, .related-content, #newsletter-clarin, .comments, #taboola-below-article-thumbnails, .article-meta, .content-reactions, .byline-wrap, .socialAuthorContainer, .authorBox, .AuthorName, .title-comments, #comments, figcaption, .product, .products, .woocommerce, .wc-block-grid, .related.products, .widget, .btn-buy, .add_to_cart_button, .breadcrumbs, #breadcrumbs').remove();
                
                // 3. Quitar imágenes internas del cuerpo (para dejar solo la imagen destacada principal)
                $('img').remove();
                
                // 4. Convertir todos los hipervínculos <a> en texto plano
                $('a').each((i, el) => {
                  const text = $(el).text();
                  $(el).replaceWith(text);
                });

                // 4b. Eliminar de forma genérica cualquier párrafo o bloque corto que contenga "Lee también", "Mirá también", "Temas" o comentarios
                $('p, div, strong, span, h2, h3, h4, section').each((i, el) => {
                  const text = $(el).text().trim();
                  const textLower = text.toLowerCase();
                  if (
                    (textLower.startsWith('lee también') || textLower.startsWith('lee tambien') || 
                     textLower.startsWith('mirá también') || textLower.startsWith('mira tambien') || 
                     textLower.includes('mirá también') || textLower.includes('mira tambien') || 
                     textLower.startsWith('mirá además') || textLower.startsWith('mira ademas')) && 
                    text.length < 350
                  ) {
                    $(el).remove();
                  }
                  if (
                    (textLower === 'temas' || textLower === 'temas:' || textLower.startsWith('temas ')) && 
                    text.length < 200
                  ) {
                    $(el).remove();
                  }
                  if (
                    (textLower.includes('comentar las notas de olé') || textLower === 'comentarios') && 
                    text.length < 200
                  ) {
                    $(el).remove();
                  }
                });
                
                // Obtener el HTML limpio
                let cleanedHtml = $.html();
                
                // 5. Remover firmas de autor, agencias de fotos y leyendas no deseadas en el texto
                const regexCredito = /\s*\((Foto|EFE|AP|Reuters|Télam|Telam|Gentileza|Instagram|AFP|Getty|Facebook|Twitter|X|Web|Difusión|Archivo)[\s/:][^)]+\)/gi;
                cleanedHtml = cleanedHtml.replace(regexCredito, '');
                
                cleanedHtml = cleanedHtml.replace(/<p[^>]*>La entrada.*?se publicó primero en.*?<\/p>/gi, '');
                cleanedHtml = cleanedHtml.replace(/seguir leyendo/gi, '');
                cleanedHtml = cleanedHtml.replace(/leer más/gi, '');
                cleanedHtml = cleanedHtml.replace(/continúa leyendo/gi, '');
                
                contenidoOriginal = cleanedHtml.trim();
              } catch (cleanErr) {
                console.error('Error al limpiar marcado del contenido:', cleanErr);
              }
            }

            // Resolver y optimizar (convertir a WebP y comprimir) URL de la imagen destacada para que sea absoluta
            if (imagenUrl) {
              imagenUrl = optimizarUrlImagen(resolverUrlAbsoluta(imagenUrl, item.link || campana.url_feed));
            }

            let tituloFinal = item.title;
            let contenidoFinal = contenidoOriginal;

            // Reformular con IA si está activado
            const autoReformular = (campana.auto_reformular == 1 || campana.auto_reformular === true || campana.auto_reformular === '1');
            if (autoReformular) {
              console.log(`Reformulando noticia con IA: "${item.title}"`);
              const reformulado = await reformularNoticia(item.title, contenidoOriginal, apiKeys, zaiKey);
              tituloFinal = reformulado.titulo;
              contenidoFinal = reformulado.contenido;
            }

            // Establecer estado
            const autoPublicar = (campana.auto_publicar == 1 || campana.auto_publicar === true || campana.auto_publicar === '1');
            const estadoNoticia = autoPublicar ? 'publicado' : 'borrador';
            const fechaNoticia = item.pubDate ? new Date(item.pubDate).toISOString() : new Date().toISOString();

            // Enforce hard constraints on word and character counts (max 900 words, max 6000 characters)
            contenidoFinal = truncarHtml(contenidoFinal, 900, 6000);

            // Insertar en base de datos
            await new Promise((res, rej) => {
              db.run(`
                INSERT INTO noticias (titulo, contenido, fecha, categoria_id, imagen_url, estado, url_original)
                VALUES (?, ?, ?, ?, ?, ?, ?)
              `, [tituloFinal, contenidoFinal, fechaNoticia, campana.categoria_id, imagenUrl, estadoNoticia, item.link], (err) => {
                if (err) rej(err);
                else res();
              });
            });

            importados++;

            // Pausa de 4.5 segundos si está activada la reformulación para respetar la tasa de la API de Gemini (RPM de 15)
            if (autoReformular) {
              await new Promise(res => setTimeout(res, 4500));
            }
          } catch (itemErr) {
            console.error(`Error al procesar el artículo "${item.title}":`, itemErr.message);
          }
        }

        // Purgar noticias con más de 5 días de antigüedad para mantener la base de datos ligera
        purgarNoticiasAntiguas(5);

        // Actualizar la última fecha de ejecución de la campaña
        const ahora = new Date().toISOString();
        await new Promise((res) => {
          db.run('UPDATE campanas SET ultima_ejecucion = ? WHERE id = ?', [ahora, campana.id], () => res());
        });

        console.log(`Campaña "${campana.nombre}" finalizada. Importados: ${importados}`);
        resolve({ status: 'exito', importados });

      } catch (error) {
        console.error(`Error al procesar campaña "${campana.nombre}":`, error);
        const ahora = new Date();
        const frecuencia = campana.frecuencia_minutos || 60;
        let fechaUltimaEjecucion = ahora;
        
        // Si la frecuencia es mayor a 12 horas (720 minutos), se calcula un desfase en la base de datos para que reintente en 12 horas.
        // De lo contrario, se guarda 'ahora' para reintentar en su frecuencia normal.
        if (frecuencia > 720) {
          fechaUltimaEjecucion = new Date(ahora.getTime() - (frecuencia - 720) * 60 * 1000);
        }
        
        db.run('UPDATE campanas SET ultima_ejecucion = ? WHERE id = ?', [fechaUltimaEjecucion.toISOString(), campana.id], () => {
          reject(error);
        });
      }
    });
  });
}

// Función para purgar automáticamente noticias con más de X días de antigüedad
function purgarNoticiasAntiguas(dias = 5) {
  try {
    const fechaLimite = new Date(Date.now() - dias * 24 * 60 * 60 * 1000).toISOString();
    db.run('DELETE FROM noticias WHERE fecha < ?', [fechaLimite], function(err) {
      if (err) {
        console.error(`Error al purgar noticias antiguas (> ${dias} días):`, err.message);
      } else if (this && this.changes > 0) {
        console.log(`🧹 Purgado de BD: Se eliminaron ${this.changes} noticias con más de ${dias} días de antigüedad.`);
      }
    });
  } catch (e) {
    console.error('Error al ejecutar purgarNoticiasAntiguas:', e.message);
  }
}

// Programador automático de cron de campañas
function inicializarCronCampanas() {
  // Purgar noticias viejas en el arranque
  purgarNoticiasAntiguas(5);

  // Cancelar tareas existentes
  Object.keys(cronTasks).forEach(key => {
    cronTasks[key].stop();
    delete cronTasks[key];
  });

  // Tarea recurrente cada 6 horas para asegurar la purga periódica de la base de datos
  cronTasks['purge_old_news'] = cron.schedule('0 */6 * * *', () => {
    purgarNoticiasAntiguas(5);
  });

  // Cargar campañas activas de la BD
  db.all("SELECT id, nombre, frecuencia_minutos FROM campanas WHERE estado = 'activa'", (err, rows) => {
    if (err) {
      console.error('Error al cargar campañas para el cron:', err);
      return;
    }

    rows.forEach((campana) => {
      // WPeMatico cron expression (ej: cada X minutos)
      const minutos = campana.frecuencia_minutos;
      let cronExpr = `*/${minutos} * * * *`;
      
      // Ajustar si minutos son mayores a 59
      if (minutos >= 60) {
        const horas = Math.floor(minutos / 60);
        cronExpr = `0 */${horas} * * *`;
      }

      console.log(`Programando campaña "${campana.nombre}" (ID: ${campana.id}) para ejecutarse: ${cronExpr}`);

      cronTasks[campana.id] = cron.schedule(cronExpr, () => {
        procesarCampana(campana.id).catch(err => {
          console.error(`Error en la ejecución automática de la campaña ${campana.id}:`, err);
        });
      });
    });
  });
}

// Inicializar el cron al levantar el servidor
inicializarCronCampanas();

// Endpoint de Vercel Cron para importación programada de campañas
app.get('/api/cron', async (req, res) => {
  console.log('Ejecutando Cron Job de Importación desde /api/cron...');
  purgarNoticiasAntiguas(5);
  
  db.all('SELECT id, frecuencia_minutos, ultima_ejecucion, estado FROM campanas WHERE estado = \'activa\'', async (err, campanas) => {
    if (err) {
      console.error('Error en cron al consultar campañas:', err.message);
      return res.status(500).json({ error: err.message });
    }

    const ahora = new Date();
    const resultados = [];

    for (const campana of campanas) {
      let necesitaEjecutar = false;

      if (!campana.ultima_ejecucion) {
        necesitaEjecutar = true;
      } else {
        try {
          const ultimaEj = new Date(campana.ultima_ejecucion);
          const diferenciaMinutos = Math.floor((ahora - ultimaEj) / (1000 * 60));
          if (diferenciaMinutos >= (campana.frecuencia_minutos || 60)) {
            necesitaEjecutar = true;
          }
        } catch (e) {
          necesitaEjecutar = true;
        }
      }

      if (necesitaEjecutar) {
        console.log(`Cron programó ejecutar campaña ${campana.id}`);
        try {
          const resultado = await procesarCampana(campana.id);
          console.log(`Campaña ${campana.id} completada por Cron.`);
          resultados.push({ id: campana.id, status: 'completada', resultado });
        } catch (errCamp) {
          console.error(`Error en campaña ${campana.id} por Cron:`, errCamp.message);
          resultados.push({ id: campana.id, status: 'error', error: errCamp.message });
        }
        // Esperar 2 segundos entre campañas para espaciar las solicitudes a Gemini
        await new Promise(r => setTimeout(r, 2000));
      }
    }

    res.json({
      mensaje: 'Procesamiento de Cron completado',
      fecha: ahora.toISOString(),
      campanasProcesadas: resultados
    });
  });
});

// ==========================================
// ENDPOINTS DE API REST (FRONTEND Y ADMIN)
// ==========================================

// --- APIs Públicas ---

// Obtener todas las categorías (sincronizando con almacén en la nube para persistencia serverless)
const disenoMap = {
  'grid': 'g',
  'grid-2col': '2',
  'carousel': 'c',
  'list': 'l',
  'featured': 'f',
  'mosaic': 'm',
  'carousel-infinite': 'i',
  'title-overlay': 'o',
  'large-image': 'd'
};

const reverseDisenoMap = {
  'g': 'grid',
  '2': 'grid-2col',
  'c': 'carousel',
  'l': 'list',
  'f': 'featured',
  'm': 'mosaic',
  'i': 'carousel-infinite',
  'o': 'title-overlay',
  'd': 'large-image'
};

// Obtener todas las categorías (sincronizando con almacén en la nube para persistencia serverless)
async function getCategoriasConfigFromCloud() {
  const now = Date.now();
  if (cachedCategoriasConfig && (now - cachedCategoriasConfigTime < CACHE_TTL_MS)) {
    return cachedCategoriasConfig;
  }

  let cloudConfig = {};
  let format = 'new';
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2000); // 2s timeout
    
    const kvRes = await fetch('https://keyvalue.immanuel.co/api/KeyVal/GetValue/nwoxgbkq/categorias_config', {
      signal: controller.signal
    });
    clearTimeout(timeoutId);

    if (kvRes.ok) {
      const text = await kvRes.text();
      if (text) {
        const hexClean = text.replace(/"/g, '').trim();
        if (hexClean) {
          const decodedString = Buffer.from(hexClean, 'hex').toString('utf-8');

          if (decodedString.trim().startsWith('{')) {
            try {
              cloudConfig = JSON.parse(decodedString);
              format = 'old';
            } catch (e) {
              console.error('Error parsing old format JSON in getCategoriasConfigFromCloud:', e.message);
            }
          } else {
            // New format: id:disenoShort:limite:posicionShort:orden
            const parsedConfig = {};
            decodedString.split(',').forEach(item => {
              const parts = item.split(':');
              if (parts.length >= 3) {
                const catId = parseInt(parts[0], 10);
                const disenoShort = parts[1];
                const limite = parseInt(parts[2], 10);
                const posShort = parts[3] || 'i';
                const ordVal = parseInt(parts[4], 10) || 0;
                if (!isNaN(catId)) {
                  parsedConfig[catId] = {
                    diseno_home: reverseDisenoMap[disenoShort] || 'grid',
                    limite_home: limite,
                    posicion_home: posShort === 'd' ? 'derecha' : 'izquierda',
                    orden: ordVal
                  };
                }
              }
            });
            cloudConfig = parsedConfig;
            format = 'new';
          }
          cachedCategoriasConfig = { format, data: cloudConfig };
          cachedCategoriasConfigTime = now;
        }
      }
    }
  } catch (e) {
    console.error('Error al recuperar configuración de categorías desde la nube:', e.message);
  }
  return cachedCategoriasConfig || { format: 'new', data: {} };
}

// Obtener todas las categorías (sincronizando con almacén en la nube para persistencia serverless)
app.get('/api/categorias', (req, res) => {
  db.all('SELECT * FROM categorias', async (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });

    try {
      const cloudConfigWrapper = await getCategoriasConfigFromCloud();
      const isOldFormat = cloudConfigWrapper.format === 'old';
      const cloudData = cloudConfigWrapper.data;

      rows = rows.map(row => {
        if (isOldFormat) {
          const config = cloudData[row.slug] || cloudData[row.nombre];
          if (config) {
            return {
              ...row,
              diseno_home: config.diseno_home || row.diseno_home,
              limite_home: config.limite_home || row.limite_home,
              posicion_home: config.posicion_home || row.posicion_home || 'izquierda',
              orden: config.orden !== undefined ? config.orden : (row.orden || 0)
            };
          }
        } else {
          const config = cloudData[row.id];
          if (config) {
            return {
              ...row,
              diseno_home: config.diseno_home || row.diseno_home,
              limite_home: config.limite_home || row.limite_home,
              posicion_home: config.posicion_home || row.posicion_home || 'izquierda',
              orden: config.orden !== undefined ? config.orden : (row.orden || 0)
            };
          }
        }
        return row;
      });
    } catch (e) {
      console.error('Error al sincronizar categorías con la nube:', e.message);
    }

    res.json(rows);
  });
});


// Obtener últimas noticias (publicadas)
app.get('/api/noticias', (req, res) => {
  const { categoria, limite = 10, offset = 0 } = req.query;
  let query = "SELECT n.*, c.nombre as categoria_nombre, c.nombre as categoria_name, c.slug as categoria_slug FROM noticias n JOIN categorias c ON n.categoria_id = c.id WHERE n.estado = 'publicado'";
  const params = [];

  if (categoria) {
    query += " AND c.slug = ?";
    params.push(categoria);
  }

  query += " ORDER BY n.fecha DESC LIMIT ? OFFSET ?";
  params.push(parseInt(limite), parseInt(offset));

  db.all(query, params, (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

app.get('/api/diag', (req, res) => {
  res.json({
    databaseType: process.env.TURSO_DATABASE_URL ? 'Turso' : 'Local SQLite',
    hasDbUrl: !!process.env.TURSO_DATABASE_URL,
    hasAuthToken: !!process.env.TURSO_AUTH_TOKEN,
    dbUrl: process.env.TURSO_DATABASE_URL
  });
});

// Obtener una noticia por ID y registrar visita (lectura)
app.get('/api/noticias/:id', (req, res) => {
  const id = req.params.id;
  db.get('SELECT n.*, c.nombre as categoria_nombre, c.nombre as categoria_name, c.slug as categoria_slug FROM noticias n JOIN categorias c ON n.categoria_id = c.id WHERE n.id = ?', [id], (err, row) => {
    if (err) return res.status(500).json({ error: err.message });
    if (!row) return res.status(404).json({ error: 'Noticia no encontrada' });

    // Incrementar visitas
    db.run('UPDATE noticias SET visitas = visitas + 1 WHERE id = ?', [id]);

    res.json(row);
  });
});

// Obtener reproductores de audio activos
app.get('/api/reproductores', (req, res) => {
  db.all('SELECT * FROM reproductores WHERE activo = 1', (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

// Obtener configuraciones públicas
app.get('/api/configuraciones', (req, res) => {
  db.all('SELECT clave, valor FROM configuraciones WHERE clave != "gemini_api_key"', (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    const config = {};
    rows.forEach(r => { config[r.clave] = r.valor; });
    res.json(config);
  });
});

// --- APIs de Administración ---

// Obtener estadísticas del dashboard
app.get('/api/admin/estadisticas', (req, res) => {
  const stats = {};
  
  db.get("SELECT COUNT(*) as count FROM noticias WHERE DATE(fecha) = DATE('now')", (err, row) => {
    stats.noticiasHoy = row ? row.count : 0;
    
    db.get("SELECT COUNT(*) as count FROM noticias WHERE estado = 'borrador'", (err, row) => {
      stats.borradores = row ? row.count : 0;
      
      db.get("SELECT SUM(visitas) as total FROM noticias", (err, row) => {
        stats.lecturasTotales = row && row.total ? row.total : 0;
        res.json(stats);
      });
    });
  });
});

// Obtener todas las noticias (para el listado del admin, incluye borradores)
app.get('/api/admin/noticias', (req, res) => {
  db.all('SELECT n.*, c.nombre as categoria_nombre, c.nombre as categoria_name FROM noticias n JOIN categorias c ON n.categoria_id = c.id ORDER BY n.fecha DESC', (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

// Crear noticia
app.post('/api/admin/noticias', (req, res) => {
  const { titulo, contenido, copete, autor, categoria_id, imagen_url, estado } = req.body;
  const fecha = new Date().toISOString();
  db.run(`
    INSERT INTO noticias (titulo, contenido, copete, autor, fecha, categoria_id, imagen_url, estado)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `, [titulo, contenido, copete, autor, fecha, categoria_id, imagen_url, estado], function(err) {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ id: this.lastID, message: 'Noticia creada con éxito' });
  });
});

// Editar noticia
app.put('/api/admin/noticias/:id', (req, res) => {
  const id = req.params.id;
  const { titulo, contenido, copete, autor, categoria_id, imagen_url, estado } = req.body;
  db.run(`
    UPDATE noticias
    SET titulo = ?, contenido = ?, copete = ?, autor = ?, categoria_id = ?, imagen_url = ?, estado = ?
    WHERE id = ?
  `, [titulo, contenido, copete, autor, categoria_id, imagen_url, estado, id], (err) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ message: 'Noticia actualizada con éxito' });
  });
});

// Eliminar noticia
app.delete('/api/admin/noticias/:id', (req, res) => {
  const id = req.params.id;
  db.run('DELETE FROM noticias WHERE id = ?', [id], (err) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ message: 'Noticia eliminada con éxito' });
  });
});

// --- APIs del Content Importer (Campañas RSS) ---

// Obtener todas las campañas
app.get('/api/admin/campanas', (req, res) => {
  db.all('SELECT c.*, cat.nombre as categoria_nombre FROM campanas c JOIN categorias cat ON c.categoria_id = cat.id', (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

// Crear campaña
app.post('/api/admin/campanas', (req, res) => {
  const { nombre, url_feed, categoria_id, frecuencia_minutos, limite_por_ejecucion, estado, auto_reformular, auto_publicar } = req.body;
  const estadoFinal = estado === 'pausada' ? 'pausada' : 'activa';
  db.run(`
    INSERT INTO campanas (nombre, url_feed, categoria_id, frecuencia_minutos, limite_por_ejecucion, estado, auto_reformular, auto_publicar)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `, [nombre, url_feed, categoria_id, frecuencia_minutos, limite_por_ejecucion, estadoFinal, auto_reformular, auto_publicar], function(err) {
    if (err) return res.status(500).json({ error: err.message });
    inicializarCronCampanas(); // Recargar programaciones cron
    res.json({ id: this.lastID, message: 'Campaña creada con éxito' });
  });
});

// Editar campaña
app.put('/api/admin/campanas/:id', (req, res) => {
  const id = req.params.id;
  const { nombre, url_feed, categoria_id, frecuencia_minutos, limite_por_ejecucion, estado, auto_reformular, auto_publicar } = req.body;
  db.run(`
    UPDATE campanas
    SET nombre = ?, url_feed = ?, categoria_id = ?, frecuencia_minutos = ?, limite_por_ejecucion = ?, estado = ?, auto_reformular = ?, auto_publicar = ?
    WHERE id = ?
  `, [nombre, url_feed, categoria_id, frecuencia_minutos, limite_por_ejecucion, estado, auto_reformular, auto_publicar, id], (err) => {
    if (err) return res.status(500).json({ error: err.message });
    inicializarCronCampanas(); // Recargar programaciones cron
    res.json({ message: 'Campaña actualizada con éxito' });
  });
});

// Eliminar campaña
app.delete('/api/admin/campanas/:id', (req, res) => {
  const id = req.params.id;
  db.run('DELETE FROM campanas WHERE id = ?', [id], (err) => {
    if (err) return res.status(500).json({ error: err.message });
    inicializarCronCampanas();
    res.json({ message: 'Campaña eliminada con éxito' });
  });
});

// Ejecutar campaña manualmente (Streaming para evitar Error 504 de Vercel)
app.post('/api/admin/campanas/:id/ejecutar', async (req, res) => {
  const id = req.params.id;
  
  // Vercel cierra la conexión si no hay respuesta en 10s (504).
  // Escribimos los headers y enviamos espacios (JSON válido) para mantenerla viva.
  res.writeHead(200, {
    'Content-Type': 'application/json',
    'Transfer-Encoding': 'chunked'
  });
  
  const keepAlive = setInterval(() => {
    res.write(' ');
  }, 3000);

  try {
    const resultado = await procesarCampana(id);
    clearInterval(keepAlive);
    res.write(JSON.stringify({ message: 'Campaña ejecutada manualmente con éxito', resultado }));
    res.end();
  } catch (error) {
    clearInterval(keepAlive);
    res.write(JSON.stringify({ error: error.message }));
    res.end();
  }
});

// Endpoint de reformulación por IA manual (para revisar borradores o importar manualmente)
app.post('/api/admin/reformular', async (req, res) => {
  const { titulo, contenido } = req.body;
  
  // Obtener la clave API de la base de datos
  db.get("SELECT valor FROM configuraciones WHERE clave = 'gemini_api_key'", async (err, row) => {
    if (err) return res.status(500).json({ error: err.message });
    const apiKey = row ? row.valor : '';
    
    try {
      const reformulado = await reformularNoticia(titulo, contenido, apiKey);
      res.json(reformulado);
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });
});

// Obtener todas las configuraciones administrativas (incluyendo API key)
app.get('/api/admin/configuraciones', (req, res) => {
  db.all('SELECT * FROM configuraciones', (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    const config = {};
    rows.forEach(r => { config[r.clave] = r.valor; });
    res.json(config);
  });
});

// Guardar configuraciones
app.post('/api/admin/configuraciones', (req, res) => {
  const configs = req.body; // Objeto de clave-valor
  const stmt = db.prepare('INSERT OR REPLACE INTO configuraciones (clave, valor) VALUES (?, ?)');
  
  db.serialize(() => {
    Object.keys(configs).forEach((key) => {
      stmt.run(key, configs[key]);
    });
    stmt.finalize((err) => {
      if (err) return res.status(500).json({ error: err.message });
      res.json({ message: 'Configuraciones guardadas con éxito' });
    });
  });
});

// Asegurar que exista la carpeta public/uploads (silenciar errores en entornos de solo lectura como Vercel)
const uploadsDir = path.join(__dirname, 'public', 'uploads');
try {
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }
} catch (err) {
  console.warn('Advertencia: No se pudo crear la carpeta public/uploads (esperable en Vercel):', err.message);
}

// Función auxiliar unificada para procesar y guardar archivos / imágenes
async function procesarSubidaArchivo(base64Data, res) {
  if (!base64Data) {
    return res.status(400).json({ error: 'No se recibió ningún archivo base64' });
  }

  try {
    const matches = base64Data.match(/^data:([^;]+);base64,(.+)$/);
    if (!matches || matches.length !== 3) {
      return res.status(400).json({ error: 'Formato base64 inválido' });
    }

    const mimeType = matches[1];
    const buffer = Buffer.from(matches[2], 'base64');

    let ext = 'webp';
    if (mimeType.includes('png')) ext = 'png';
    else if (mimeType.includes('jpeg') || mimeType.includes('jpg')) ext = 'jpg';
    else if (mimeType.includes('gif')) ext = 'gif';
    else if (mimeType.includes('mp4')) ext = 'mp4';
    else if (mimeType.includes('webm')) ext = 'webm';

    // 1. Si no estamos en producción o si fs es escribible, intentar guardar localmente
    const uniqueName = `upload_${Date.now()}_${Math.round(Math.random() * 1000)}.${ext}`;
    const filePath = path.join(uploadsDir, uniqueName);

    try {
      if (!fs.existsSync(uploadsDir)) {
        fs.mkdirSync(uploadsDir, { recursive: true });
      }
      fs.writeFileSync(filePath, buffer);
      return res.json({ url: `/uploads/${uniqueName}` });
    } catch (fsErr) {
      console.warn('Escritura local en /uploads/ no disponible (esperable en Vercel):', fsErr.message);
    }

    // 2. Intentar subir a Catbox con User-Agent
    try {
      const formData = new FormData();
      formData.append('reqtype', 'fileupload');
      const fileBlob = new Blob([buffer], { type: mimeType });
      formData.append('fileToUpload', fileBlob, uniqueName);

      const uploadRes = await fetch('https://catbox.moe/user/api.php', {
        method: 'POST',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        },
        body: formData
      });

      if (uploadRes.ok) {
        const fileUrl = await uploadRes.text();
        if (fileUrl && fileUrl.trim().startsWith('http')) {
          return res.json({ url: fileUrl.trim() });
        }
      }
    } catch (uploadError) {
      console.warn('Subida a Catbox falló, usando fallback Data URI:', uploadError.message);
    }

    // 3. Fallback infalible: devolver Data URI (Base64) para que la imagen/GIF funcione al 100%
    return res.json({ url: base64Data });
  } catch (error) {
    console.error('Error al procesar archivo:', error);
    return res.status(500).json({ error: error.message });
  }
}

// Endpoint para subir imagen (base64)
app.post('/api/admin/subir-imagen', async (req, res) => {
  const data = req.body.imagenBase64 || req.body.archivoBase64;
  await procesarSubidaArchivo(data, res);
});

// Endpoint para subir archivo multimedia (GIF, video, imagen)
app.post('/api/admin/subir-archivo', async (req, res) => {
  const data = req.body.archivoBase64 || req.body.imagenBase64;
  await procesarSubidaArchivo(data, res);
});


// --- APIs de Publicidades ---

// Funciones auxiliares para sincronización de publicidades en la nube
async function savePublicidadesToCloud(ads) {
  try {
    const val = Buffer.from(JSON.stringify(ads)).toString('hex');
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3000); // 3s timeout
    await fetch(`https://keyvalue.immanuel.co/api/KeyVal/UpdateValue/nwoxgbkq/publicidades_config/${val}`, {
      method: 'POST',
      signal: controller.signal
    });
    clearTimeout(timeoutId);
  } catch (e) {
    console.error('Error al guardar publicidades en la nube:', e.message);
  }
}

async function getPublicidadesFromCloud(sqliteRows) {
  const now = Date.now();
  if (cachedPublicidadesConfig && (now - cachedPublicidadesConfigTime < CACHE_TTL_MS)) {
    return cachedPublicidadesConfig;
  }

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2000); // 2s timeout
    const kvRes = await fetch('https://keyvalue.immanuel.co/api/KeyVal/GetValue/nwoxgbkq/publicidades_config', {
      signal: controller.signal
    });
    clearTimeout(timeoutId);

    if (kvRes.ok) {
      const text = await kvRes.text();
      if (text) {
        const hexClean = text.replace(/"/g, '').trim();
        if (hexClean) {
          const decodedString = Buffer.from(hexClean, 'hex').toString('utf-8');
          const parsed = JSON.parse(decodedString);
          cachedPublicidadesConfig = parsed;
          cachedPublicidadesConfigTime = now;
          return parsed;
        }
      }
    }
  } catch (e) {
    console.error('Error al recuperar publicidades desde la nube:', e.message);
  }
  return sqliteRows;
}

// Obtener publicidades activas (público)
app.get('/api/publicidades', (req, res) => {
  db.all('SELECT * FROM publicidades WHERE activo = 1', async (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    const cloudRows = await getPublicidadesFromCloud(rows);
    const activeCloudRows = cloudRows.filter(r => r.activo === 1);
    res.json(activeCloudRows);
  });
});

// --- Generador de Feeds RSS por Categoría ---
app.get('/categoria/:slug/feed', (req, res) => {
  const slug = req.params.slug;
  db.get('SELECT * FROM categorias WHERE slug = ?', [slug], (err, category) => {
    if (err) return res.status(500).send('Error de base de datos (get category): ' + err.message);
    if (!category) return res.status(404).send('Categoría no encontrada');

    db.all('SELECT n.*, c.nombre as categoria_nombre FROM noticias n JOIN categorias c ON n.categoria_id = c.id WHERE c.slug = ? AND n.estado = \'publicado\' ORDER BY n.fecha DESC LIMIT 20', [slug], (err, rows) => {
      if (err) return res.status(500).send('Error de base de datos (get noticias): ' + err.message);

      const protocol = req.headers['x-forwarded-proto'] || 'http';
      const host = req.headers.host;
      const siteUrl = `${protocol}://${host}`;

      const escapeXmlAttr = (str) => {
        if (!str) return '';
        return str
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&apos;');
      };

      const obtenerImagenOriginal = (url) => {
        if (!url) return '';
        if (url.includes('wsrv.nl')) {
          try {
            const parsed = new URL(url);
            const original = parsed.searchParams.get('url');
            if (original) return decodeURIComponent(original);
          } catch (e) {
            // fallback
          }
        }
        return url;
      };

      const obtenerTipoMime = (url) => {
        if (!url) return 'image/jpeg';
        const ext = url.split('?')[0].split('.').pop().toLowerCase();
        if (ext === 'png') return 'image/png';
        if (ext === 'webp') return 'image/webp';
        if (ext === 'gif') return 'image/gif';
        return 'image/jpeg';
      };

      let xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"
	xmlns:content="http://purl.org/rss/1.0/modules/content/"
	xmlns:wfw="http://wellformedweb.org/CommentAPI/"
	xmlns:dc="http://purl.org/dc/elements/1.1/"
	xmlns:atom="http://www.w3.org/2005/Atom"
	xmlns:sy="http://purl.org/rss/1.0/modules/syndication/"
	xmlns:slash="http://purl.org/rss/1.0/modules/slash/"
	xmlns:media="http://search.yahoo.com/mrss/"
>
<channel>
	<title><![CDATA[Pehuenia Online - ${category.nombre}]]></title>
	<atom:link href="${escapeXmlAttr(siteUrl)}/categoria/${slug}/feed" rel="self" type="application/rss+xml" />
	<link>${escapeXmlAttr(siteUrl)}</link>
	<description><![CDATA[Noticias de la categoría ${category.nombre} en Pehuenia Online]]></description>
	<lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
	<language>es-ES</language>
	<sy:updatePeriod>hourly</sy:updatePeriod>
	<sy:updateFrequency>1</sy:updateFrequency>
`;

      rows.forEach(n => {
        const itemUrl = `${siteUrl}/#/noticia/${n.id}`;
        const pubDate = new Date(n.fecha).toUTCString();
        const defaultImg = 'https://images.unsplash.com/photo-1495020689067-958852a6565d?q=80&w=600';
        const originalImg = obtenerImagenOriginal(n.imagen_url || defaultImg);
        const mimeType = obtenerTipoMime(originalImg);
        const fullContentHtml = `<p><img src="${originalImg}" alt="${n.titulo}" /></p>${n.contenido}`;

        xml += `	<item>
		<title><![CDATA[${n.titulo}]]></title>
		<link>${escapeXmlAttr(itemUrl)}</link>
		<guid isPermaLink="false">${escapeXmlAttr(itemUrl)}</guid>
		<pubDate>${pubDate}</pubDate>
		<description><![CDATA[${fullContentHtml}]]></description>
		<content:encoded><![CDATA[${fullContentHtml}]]></content:encoded>
		<enclosure url="${escapeXmlAttr(originalImg)}" type="${mimeType}" length="0" />
		<media:content url="${escapeXmlAttr(originalImg)}" medium="image" />
	</item>
`;
      });

      xml += `</channel>
</rss>`;

      res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8');
      res.send(xml);
    });
  });
});

// Alias para los feeds
app.get('/feed/:slug', (req, res) => {
  res.redirect(`/categoria/${req.params.slug}/feed`);
});

// Obtener todas las publicidades (admin)
app.get('/api/admin/publicidades', (req, res) => {
  db.all('SELECT * FROM publicidades ORDER BY id DESC', async (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    const cloudRows = await getPublicidadesFromCloud(rows);
    res.json(cloudRows);
  });
});

// Crear publicidad
app.post('/api/admin/publicidades', (req, res) => {
  cachedPublicidadesConfig = null; // Invalida caché
  const { nombre, tipo, formato, url_archivo, url_destino, activo } = req.body;
  
  db.all('SELECT * FROM publicidades ORDER BY id DESC', async (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    
    let currentAds = await getPublicidadesFromCloud(rows);
    const newId = currentAds.length > 0 ? Math.max(...currentAds.map(a => a.id)) + 1 : 1;
    
    const newAd = {
      id: newId,
      nombre,
      tipo,
      formato,
      url_archivo,
      url_destino,
      activo: parseInt(activo, 10) || 0
    };
    
    currentAds.unshift(newAd); // Agregar al inicio
    
    // Guardar en la nube
    await savePublicidadesToCloud(currentAds);
    
    // Guardar localmente
    db.run(`
      INSERT INTO publicidades (id, nombre, tipo, formato, url_archivo, url_destino, activo)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `, [newId, nombre, tipo, formato, url_archivo, url_destino, activo], function(dbErr) {
      res.json({ id: newId, message: 'Publicidad creada con éxito' });
    });
  });
});

// Actualizar publicidad
app.put('/api/admin/publicidades/:id', (req, res) => {
  cachedPublicidadesConfig = null; // Invalida caché
  const id = parseInt(req.params.id, 10);
  const { nombre, tipo, formato, url_archivo, url_destino, activo } = req.body;
  
  db.all('SELECT * FROM publicidades ORDER BY id DESC', async (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    
    let currentAds = await getPublicidadesFromCloud(rows);
    
    let adIndex = currentAds.findIndex(a => a.id === id);
    if (adIndex !== -1) {
      currentAds[adIndex] = {
        id,
        nombre,
        tipo,
        formato,
        url_archivo,
        url_destino,
        activo: parseInt(activo, 10) || 0
      };
    } else {
      currentAds.unshift({
        id,
        nombre,
        tipo,
        formato,
        url_archivo,
        url_destino,
        activo: parseInt(activo, 10) || 0
      });
    }
    
    // Guardar en la nube
    await savePublicidadesToCloud(currentAds);
    
    // Actualizar localmente
    db.run(`
      UPDATE publicidades
      SET nombre = ?, tipo = ?, formato = ?, url_archivo = ?, url_destino = ?, activo = ?
      WHERE id = ?
    `, [nombre, tipo, formato, url_archivo, url_destino, activo, id], (dbErr) => {
      res.json({ message: 'Publicidad actualizada con éxito' });
    });
  });
});

// Eliminar publicidad
app.delete('/api/admin/publicidades/:id', (req, res) => {
  cachedPublicidadesConfig = null; // Invalida caché
  const id = parseInt(req.params.id, 10);
  
  db.all('SELECT * FROM publicidades ORDER BY id DESC', async (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    
    let currentAds = await getPublicidadesFromCloud(rows);
    currentAds = currentAds.filter(a => a.id !== id);
    
    // Guardar en la nube
    await savePublicidadesToCloud(currentAds);
    
    // Borrar localmente
    db.run('DELETE FROM publicidades WHERE id = ?', [id], (dbErr) => {
      res.json({ message: 'Publicidad eliminada con éxito' });
    });
  });
});

// --- API de Configuración de Diseño de Categorías ---

// Actualizar configuración de diseño y límite de una categoría (guardando en SQLite y sincronizando con la nube)
app.put('/api/admin/categorias/:id', (req, res) => {
  cachedCategoriasConfig = null; // Invalida caché de categorías
  const id = parseInt(req.params.id, 10);
  const { diseno_home, limite_home, posicion_home, orden } = req.body;
  
  db.all('SELECT * FROM categorias', async (err, categoriasList) => {
    if (err) return res.status(500).json({ error: err.message });
    
    const categoryRow = categoriasList.find(c => c.id === id);
    if (!categoryRow) return res.status(404).json({ error: 'Categoría no encontrada' });

    const slug = categoryRow.slug;

    // 1. Obtener la config actual de la nube
    let cloudConfig = {};
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2000);
      const kvRes = await fetch('https://keyvalue.immanuel.co/api/KeyVal/GetValue/nwoxgbkq/categorias_config', {
        signal: controller.signal
      });
      clearTimeout(timeoutId);
      if (kvRes.ok) {
        const text = await kvRes.text();
        if (text) {
          const hexClean = text.replace(/"/g, '').trim();
          if (hexClean) {
            const decodedString = Buffer.from(hexClean, 'hex').toString('utf-8');
            if (decodedString.trim().startsWith('{')) {
              try {
                const oldConfig = JSON.parse(decodedString);
                categoriasList.forEach(cat => {
                  const config = oldConfig[cat.slug] || oldConfig[cat.nombre];
                  if (config) {
                    cloudConfig[cat.id] = {
                      diseno_home: config.diseno_home || cat.diseno_home,
                      limite_home: config.limite_home || cat.limite_home,
                      posicion_home: config.posicion_home || cat.posicion_home || 'izquierda',
                      orden: config.orden !== undefined ? config.orden : (cat.orden || 0)
                    };
                  }
                });
              } catch (e) {
                console.error('Error parsing old format JSON in PUT:', e.message);
              }
            } else {
              // New format: id:disenoShort:limite:posicionShort:orden
              decodedString.split(',').forEach(item => {
                const parts = item.split(':');
                if (parts.length >= 3) {
                  const catId = parseInt(parts[0], 10);
                  const disenoShort = parts[1];
                  const limite = parseInt(parts[2], 10);
                  const posShort = parts[3] || 'i';
                  const ordVal = parseInt(parts[4], 10) || 0;
                  if (!isNaN(catId)) {
                    cloudConfig[catId] = {
                      diseno_home: reverseDisenoMap[disenoShort] || 'grid',
                      limite_home: limite,
                      posicion_home: posShort === 'd' ? 'derecha' : 'izquierda',
                      orden: ordVal
                    };
                  }
                }
              });
            }
          }
        }
      }
    } catch (e) {
      console.error('Error al recuperar config actual de la nube:', e.message);
    }

    // 2. Modificar solo la categoría que estamos actualizando
    cloudConfig[id] = {
      diseno_home,
      limite_home: parseInt(limite_home, 10) || 3,
      posicion_home: posicion_home || 'izquierda',
      orden: parseInt(orden, 10) || 0
    };

    // 3. Serializar en la nueva estructura compacta
    const serializedParts = [];
    for (const catId of Object.keys(cloudConfig)) {
      const config = cloudConfig[catId];
      const disenoShort = disenoMap[config.diseno_home] || 'g';
      const posShort = config.posicion_home === 'derecha' ? 'd' : 'i';
      const ordVal = config.orden || 0;
      serializedParts.push(`${catId}:${disenoShort}:${config.limite_home}:${posShort}:${ordVal}`);
    }
    const serializedString = serializedParts.join(',');

    // 4. Guardar de vuelta en la nube
    try {
      const val = Buffer.from(serializedString).toString('hex');
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3000);
      await fetch(`https://keyvalue.immanuel.co/api/KeyVal/UpdateValue/nwoxgbkq/categorias_config/${val}`, {
        method: 'POST',
        signal: controller.signal
      });
      clearTimeout(timeoutId);
    } catch (e) {
      console.error('Error al guardar configuración en la nube:', e.message);
    }

    // 5. Guardar en la base de datos local / nube Turso
    db.run(`
      UPDATE categorias
      SET diseno_home = ?, limite_home = ?, posicion_home = ?, orden = ?
      WHERE id = ?
    `, [diseno_home, parseInt(limite_home, 10) || 3, posicion_home || 'izquierda', parseInt(orden, 10) || 0, id], (updateErr) => {
      if (updateErr) {
        return res.status(500).json({ error: updateErr.message });
      }
      res.json({ message: 'Diseño de categoría actualizado con éxito' });
    });
  });
});

// Endpoint bulk para actualizar configuraciones de categorías en lote (bulk)
app.put('/api/admin/categorias-bulk', (req, res) => {
  cachedCategoriasConfig = null; // Invalida caché de categorías
  const updates = req.body;
  if (!Array.isArray(updates)) {
    return res.status(400).json({ error: 'Payload must be an array of category updates.' });
  }

  db.all('SELECT * FROM categorias', async (err, categoriasList) => {
    if (err) return res.status(500).json({ error: err.message });

    let cloudConfig = {};
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2000);
      const kvRes = await fetch('https://keyvalue.immanuel.co/api/KeyVal/GetValue/nwoxgbkq/categorias_config', {
        signal: controller.signal
      });
      clearTimeout(timeoutId);
      if (kvRes.ok) {
        const text = await kvRes.text();
        if (text) {
          const hexClean = text.replace(/"/g, '').trim();
          if (hexClean) {
            const decodedString = Buffer.from(hexClean, 'hex').toString('utf-8');
            if (decodedString.trim().startsWith('{')) {
              try {
                const oldConfig = JSON.parse(decodedString);
                categoriasList.forEach(cat => {
                  const config = oldConfig[cat.slug] || oldConfig[cat.nombre];
                  if (config) {
                    cloudConfig[cat.id] = {
                      diseno_home: config.diseno_home || cat.diseno_home,
                      limite_home: config.limite_home || cat.limite_home,
                      posicion_home: config.posicion_home || cat.posicion_home || 'izquierda',
                      orden: config.orden !== undefined ? config.orden : (cat.orden || 0)
                    };
                  }
                });
              } catch (e) {
                console.error('Error parsing old format JSON in GET:', e.message);
              }
            } else {
              decodedString.split(',').forEach(item => {
                const parts = item.split(':');
                if (parts.length >= 3) {
                  const catId = parseInt(parts[0], 10);
                  const disenoShort = parts[1];
                  const limite = parseInt(parts[2], 10);
                  const posShort = parts[3] || 'i';
                  const ordVal = parseInt(parts[4], 10) || 0;
                  if (!isNaN(catId)) {
                    cloudConfig[catId] = {
                      diseno_home: reverseDisenoMap[disenoShort] || 'grid',
                      limite_home: limite,
                      posicion_home: posShort === 'd' ? 'derecha' : 'izquierda',
                      orden: ordVal
                    };
                  }
                }
              });
            }
          }
        }
      }
    } catch (e) {
      console.error('Error al recuperar config actual de la nube en bulk:', e.message);
    }

    updates.forEach(u => {
      const catId = parseInt(u.id, 10);
      const dbRow = categoriasList.find(c => c.id === catId);
      if (dbRow) {
        if (!cloudConfig[catId]) {
          cloudConfig[catId] = {
            diseno_home: dbRow.diseno_home || 'grid',
            limite_home: dbRow.limite_home || 3,
            posicion_home: dbRow.posicion_home || 'izquierda',
            orden: dbRow.orden || 0
          };
        }
        if (u.diseno_home !== undefined) cloudConfig[catId].diseno_home = u.diseno_home;
        if (u.limite_home !== undefined) cloudConfig[catId].limite_home = parseInt(u.limite_home, 10) || 3;
        if (u.posicion_home !== undefined) cloudConfig[catId].posicion_home = u.posicion_home;
        if (u.orden !== undefined) cloudConfig[catId].orden = parseInt(u.orden, 10) || 0;
      }
    });

    const serializedParts = [];
    for (const catId of Object.keys(cloudConfig)) {
      const config = cloudConfig[catId];
      const disenoShort = disenoMap[config.diseno_home] || 'g';
      const posShort = config.posicion_home === 'derecha' ? 'd' : 'i';
      const ordVal = config.orden || 0;
      serializedParts.push(`${catId}:${disenoShort}:${config.limite_home}:${posShort}:${ordVal}`);
    }
    const serializedString = serializedParts.join(',');

    try {
      const val = Buffer.from(serializedString).toString('hex');
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3000);
      await fetch(`https://keyvalue.immanuel.co/api/KeyVal/UpdateValue/nwoxgbkq/categorias_config/${val}`, {
        method: 'POST',
        signal: controller.signal
      });
      clearTimeout(timeoutId);
    } catch (e) {
      console.error('Error al guardar en bulk en la nube:', e.message);
    }

    if (updates.length === 0) {
      return res.json({ message: 'No hay categorías para actualizar' });
    }

    let updateCount = 0;
    let hasError = false;
    let errMsg = '';

    updates.forEach(u => {
      const catId = parseInt(u.id, 10);
      const dbRow = categoriasList.find(c => c.id === catId);
      if (dbRow) {
        const diseno = u.diseno_home !== undefined ? u.diseno_home : (dbRow.diseno_home || 'grid');
        const limite = u.limite_home !== undefined ? parseInt(u.limite_home, 10) || 3 : (dbRow.limite_home || 3);
        const posicion = u.posicion_home !== undefined ? u.posicion_home : (dbRow.posicion_home || 'izquierda');
        const orden = u.orden !== undefined ? parseInt(u.orden, 10) || 0 : (dbRow.orden || 0);

        db.run(`
          UPDATE categorias
          SET diseno_home = ?, limite_home = ?, posicion_home = ?, orden = ?
          WHERE id = ?
        `, [diseno, limite, posicion, orden, catId], (updateErr) => {
          updateCount++;
          if (updateErr) {
            hasError = true;
            errMsg = updateErr.message;
          }
          if (updateCount === updates.length) {
            if (hasError) {
              return res.status(500).json({ error: errMsg });
            }
            res.json({ message: 'Categorías actualizadas en lote correctamente' });
          }
        });
      } else {
        updateCount++;
        if (updateCount === updates.length) {
          if (hasError) {
            return res.status(500).json({ error: errMsg });
          }
          res.json({ message: 'Categorías actualizadas en lote correctamente' });
        }
      }
    });
  });
});


// --- APIs del Plugin Telegram Video News (Canales y Bots Apto Todo Público) ---

app.get('/api/admin/telegram/presets', async (req, res) => {
  try {
    const defaultCat = await telegramPlugin.obtenerCategoriaEntretenimiento(db);
    res.json({
      recommended_channels: telegramPlugin.RECOMMENDED_CHANNELS,
      cover_styles: telegramPlugin.COVER_STYLES,
      tone_options: telegramPlugin.TONE_OPTIONS,
      default_categoria: {
        id: defaultCat ? defaultCat.id : null,
        nombre: defaultCat ? defaultCat.nombre : 'Entretenimiento y Curiosidades',
        slug: defaultCat ? defaultCat.slug : 'entretenimiento-y-curiosidades'
      }
    });
  } catch (err) {
    console.error('Error al cargar presets de Telegram:', err);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/telegram/preview', async (req, res) => {
  try {
    const previewData = await telegramPlugin.previewCanalTelegram(req.body || {}, db);
    res.json(previewData);
  } catch (err) {
    console.error('Error en preview de Telegram:', err);
    res.status(400).json({ error: err.message || 'No se pudo obtener el video del canal o bot de Telegram.' });
  }
});

app.post('/api/admin/telegram/publicar', async (req, res) => {
  try {
    const result = await telegramPlugin.publicarNoticiaTelegram(req.body || {}, db);
    res.json({
      message: 'Noticia con video y portada generada publicada con éxito.',
      noticia: result
    });
  } catch (err) {
    console.error('Error al publicar noticia de Telegram:', err);
    res.status(400).json({ error: err.message || 'No se pudo publicar la noticia de Telegram.' });
  }
});

app.post('/api/admin/telegram/importar-lote', async (req, res) => {
  try {
    const result = await telegramPlugin.importarLoteTelegram(req.body || {}, db);
    purgarNoticiasAntiguas(5);
    res.json({
      message: `Importación finalizada: ${result.importados} publicadas, ${result.omitidos} ya existentes, ${result.rechazados} bloqueadas por filtro de seguridad.`,
      ...result
    });
  } catch (err) {
    console.error('Error en importación por lote de Telegram:', err);
    res.status(400).json({ error: err.message || 'Error al importar lote desde Telegram.' });
  }
});


// Levantar el servidor
if (process.env.NODE_ENV !== 'production' || !process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`Servidor escuchando en http://localhost:${PORT}`);
  });
}

module.exports = app;
