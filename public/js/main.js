// Lógica del Cliente - Pehuenia Online

document.addEventListener('DOMContentLoaded', () => {
  // Estado Global de la App
  const state = {
    activeCategory: 'home',
    theme: localStorage.getItem('theme') || 'light',
    currentAudio: null,
    currentAudioId: null,
    noticias: [],
    reproductores: [],
    categorias: [],
    homeBundle: null
  };
  const HOME_CACHE_KEY = 'ph_home_bundle_v3';
  let publicidadesFetchScheduled = false;

  // Elementos del DOM
  const elements = {
    themeToggle: document.getElementById('theme-toggle'),
    currentDate: document.getElementById('current-date'),
    weatherWidget: document.getElementById('weather-widget'),
    weatherTemp: document.getElementById('weather-temp'),
    weatherHum: document.getElementById('weather-hum'),
    mobileToggle: document.getElementById('mobile-toggle'),
    navLinks: document.getElementById('nav-links'),
    sections: {
      home: document.getElementById('section-home'),
      category: document.getElementById('section-category'),
      detail: document.getElementById('section-detail'),
      feeds: document.getElementById('section-feeds')
    },
    tickerTrack: document.getElementById('breaking-ticker-track'),
    heroGrid: document.getElementById('hero-grid'),
    gridProvinciales: document.getElementById('grid-provinciales'),
    listDeportes: document.getElementById('list-deportes'),
    listPoliciales: document.getElementById('list-policiales'),
    audioContainer: document.getElementById('audio-streams-container'),
    categoryPageTitle: document.getElementById('category-page-title'),
    gridCategoryPosts: document.getElementById('grid-category-posts'),
    articleDetailContent: document.getElementById('article-detail-content'),
    feedsListContainer: document.getElementById('feeds-list-container'),
    searchInput: document.getElementById('search-input'),
    searchButton: document.getElementById('search-button'),
    newsletterForm: document.getElementById('newsletter-form'),
    rateDolarOficial: document.getElementById('rate-dolar-oficial'),
    rateDolarBlue: document.getElementById('rate-dolar-blue')
  };

  let adsGeneradosGridCount = 0;

  // ==========================================
  // OPTIMIZADOR DE IMÁGENES (CDN PROXY WSRV.NL + FALLBACK AUTOMÁTICO)
  // ==========================================

  function getCanonicalImgSize(width = 480) {
    return width >= 650 ? 800 : 480;
  }

  function extractRawImageUrl(url) {
    if (!url) return '';
    if (url.includes('wsrv.nl')) {
      try {
        const urlObj = new URL(url);
        const originalUrl = urlObj.searchParams.get('url');
        if (originalUrl) return originalUrl;
      } catch (e) {
        return url;
      }
    }
    return url;
  }

  function getOptimizedImageUrl(url, width = 480) {
    if (!url) return '';
    const canonicalWidth = getCanonicalImgSize(width);
    if (url.startsWith('/api/tg-thumb')) {
      if (url.includes('w=')) {
        return url.replace(/w=\d+/, `w=${canonicalWidth}`);
      }
      return `${url}${url.includes('?') ? '&' : '?'}w=${canonicalWidth}`;
    }
    if (url.startsWith('/uploads/') || url.includes('vidanimal.org.ar') || url.startsWith('data:')) {
      return url;
    }
    const rawOriginal = extractRawImageUrl(url);
    if (rawOriginal.startsWith('http://') || rawOriginal.startsWith('https://')) {
      const q = canonicalWidth >= 800 ? 75 : 72;
      return `https://wsrv.nl/?url=${encodeURIComponent(rawOriginal)}&w=${canonicalWidth}&output=webp&q=${q}&il`;
    }
    return url;
  }

  // Fallback transparente si wsrv.nl tarda o falla al cargar una imagen externa
  document.addEventListener('error', (e) => {
    const target = e.target;
    if (!target || target.tagName !== 'IMG') return;
    const rawSrc = target.getAttribute('data-raw-src');
    if (rawSrc && rawSrc !== target.getAttribute('src') && !target.dataset.fallbackApplied) {
      target.dataset.fallbackApplied = '1';
      target.src = rawSrc;
    }
  }, true);

  function sanitizeTextForAttr(str) {
    return String(str || '').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  // ==========================================
  // CONSENTIMIENTO DE COOKIES Y GDPR
  // ==========================================

  function setupCookieConsent() {
    const CONSENT_KEY = 'ph_cookie_consent';
    const banner = document.getElementById('cookie-consent-banner');
    const modal = document.getElementById('gdpr-privacy-modal');
    const btnAccept = document.getElementById('btn-cookie-accept');
    const btnEssential = document.getElementById('btn-cookie-essential');
    const btnPolicy = document.getElementById('btn-cookie-policy');
    const btnCloseModal = document.getElementById('btn-gdpr-close');
    const btnModalAccept = document.getElementById('btn-gdpr-accept');
    const btnModalEssential = document.getElementById('btn-gdpr-essential');
    const footerPrivacyLink = document.getElementById('footer-privacy-link');

    const savePreference = (level) => {
      try {
        localStorage.setItem(CONSENT_KEY, JSON.stringify({ level, updatedAt: Date.now() }));
      } catch (e) {}
      if (banner) banner.style.display = 'none';
      if (modal) modal.classList.remove('active');
    };

    const existing = (() => {
      try { return localStorage.getItem(CONSENT_KEY); } catch (e) { return null; }
    })();

    if (!existing && banner) {
      setTimeout(() => { banner.style.display = 'block'; }, 350);
    }

    if (btnAccept) btnAccept.addEventListener('click', () => savePreference('all'));
    if (btnEssential) btnEssential.addEventListener('click', () => savePreference('essential'));
    if (btnModalAccept) btnModalAccept.addEventListener('click', () => savePreference('all'));
    if (btnModalEssential) btnModalEssential.addEventListener('click', () => savePreference('essential'));

    const openPolicyModal = (e) => {
      if (e) e.preventDefault();
      if (modal) modal.classList.add('active');
    };
    if (btnPolicy) btnPolicy.addEventListener('click', openPolicyModal);
    if (footerPrivacyLink) footerPrivacyLink.addEventListener('click', openPolicyModal);
    if (btnCloseModal && modal) btnCloseModal.addEventListener('click', () => modal.classList.remove('active'));
    if (modal) {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) modal.classList.remove('active');
      });
    }
  }

  // ==========================================
  // INICIALIZACIÓN
  // ==========================================

  function init() {
    setupDateTime();
    setupTheme();
    setupRates();
    setupEventListeners();
    setupCookieConsent();
    cargarHomeBundle();
    handleRoute();
  }

  function generarFirmaHome(bundle) {
    if (!bundle) return '';
    const heroSig = (bundle.hero || []).map((n) => `${n.id}:${n.imagen_url || ''}`).join('|');
    const leftSig = (bundle.homeLeft || [])
      .map((s) => `${s.cat && s.cat.id}:${(s.noticias || []).map((n) => n.id).join(',')}`)
      .join(';');
    const rightSig = (bundle.homeRight || [])
      .map((s) => `${s.cat && s.cat.id}:${(s.noticias || []).map((n) => n.id).join(',')}`)
      .join(';');
    return `${heroSig}__${leftSig}__${rightSig}`;
  }

  function aplicarHomeBundle(bundle) {
    if (!bundle) return;
    state.homeBundle = bundle;
    if (Array.isArray(bundle.categorias) && bundle.categorias.length > 0) {
      state.categorias = bundle.categorias;
    }

    renderTickerNoticias(bundle.ticker || []);
    renderHeroNoticias(bundle.hero || []);
    renderHomeLeftCategories(bundle.homeLeft || []);

    state.reproductores = bundle.reproductores || [];
    renderReproductores();

    renderSidebarCategoriesFromData(bundle.homeRight || []);

    if (Array.isArray(bundle.publicidades) && bundle.publicidades.length > 0) {
      publicidadesCargadas = bundle.publicidades;
      desplegarPublicidadesEstaticas();
      desplegarPopupPublicitario();
    } else if (!publicidadesFetchScheduled) {
      publicidadesFetchScheduled = true;
      setTimeout(() => {
        fetchPublicidades();
      }, 120);
    }
  }

  async function cargarHomeBundle() {
    let renderedSignature = '';

    try {
      const rawCache = localStorage.getItem(HOME_CACHE_KEY);
      if (rawCache) {
        const parsed = JSON.parse(rawCache);
        const cachedData = parsed && parsed.data ? parsed.data : parsed;
        if (cachedData && Array.isArray(cachedData.hero) && Array.isArray(cachedData.homeLeft)) {
          renderedSignature = generarFirmaHome(cachedData);
          aplicarHomeBundle(cachedData);
        }
      }
    } catch (e) {
      // Ignorar caché corrupta en localStorage
    }

    try {
      const res = await fetch('/api/home-bundle', { mode: 'cors', credentials: 'omit' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const bundle = await res.json();

      try {
        localStorage.setItem(HOME_CACHE_KEY, JSON.stringify({ ts: Date.now(), data: bundle }));
      } catch (storageErr) {}

      const freshSignature = generarFirmaHome(bundle);
      if (!renderedSignature || freshSignature !== renderedSignature) {
        aplicarHomeBundle(bundle);
      } else {
        state.homeBundle = bundle;
        if (Array.isArray(bundle.categorias) && bundle.categorias.length > 0) {
          state.categorias = bundle.categorias;
        }
      }
    } catch (err) {
      console.warn('Fallback carga paralela tras error en /api/home-bundle:', err.message);
      if (!renderedSignature) {
        fetchNoticiasTicker();
        fetchNoticiasHero();
        fetchNoticiasHomeCategorias();
        fetchReproductoresAudio();
        renderSidebarCategoriesDynamically();
      }
      if (!publicidadesFetchScheduled) {
        publicidadesFetchScheduled = true;
        fetchPublicidades();
      }
    }
  }

  // ==========================================
  // CONFIGURACIÓN DE INTERFAZ Y EVENTOS
  // ==========================================

  function setupDateTime() {
    const opciones = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
    const hoy = new Date();
    elements.currentDate.textContent = hoy.toLocaleDateString('es-ES', opciones);
  }

  function setupTheme() {
    if (state.theme === 'dark') {
      document.body.classList.add('dark-theme');
      document.body.classList.remove('light-theme');
      elements.themeToggle.innerHTML = '<i class="fa-regular fa-sun"></i>';
    } else {
      document.body.classList.add('light-theme');
      document.body.classList.remove('dark-theme');
      elements.themeToggle.innerHTML = '<i class="fa-regular fa-moon"></i>';
    }
  }

  function toggleTheme() {
    state.theme = state.theme === 'light' ? 'dark' : 'light';
    localStorage.setItem('theme', state.theme);
    setupTheme();
  }

  function setupEventListeners() {
    // Toggle tema oscuro/claro
    elements.themeToggle.addEventListener('click', toggleTheme);

    // Toggle menú móvil
    elements.mobileToggle.addEventListener('click', () => {
      elements.navLinks.classList.toggle('mobile-active');
    });

    // Soporte para abrir dropdowns haciendo click (crucial para móviles y pantallas táctiles)
    document.querySelectorAll('.dropdown-trigger').forEach(trigger => {
      trigger.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const parent = trigger.parentElement;
        
        // Cerrar otros desplegables
        document.querySelectorAll('.dropdown').forEach(d => {
          if (d !== parent) d.classList.remove('open');
        });
        
        parent.classList.toggle('open');
      });
    });

    // Cerrar desplegables al hacer click fuera
    document.addEventListener('click', () => {
      document.querySelectorAll('.dropdown').forEach(d => {
        d.classList.remove('open');
      });
    });

    // Escuchar cambios de ruta por hash
    window.addEventListener('hashchange', handleRoute);

    // Navegación por links de categorías y secciones
    document.querySelectorAll('[data-category]').forEach(link => {
      link.addEventListener('click', (e) => {
        e.preventDefault();
        const category = link.getAttribute('data-category');
        elements.navLinks.classList.remove('mobile-active'); // Cerrar menú móvil
        
        // Cerrar todos los desplegables al seleccionar una categoría
        document.querySelectorAll('.dropdown').forEach(d => d.classList.remove('open'));
        
        if (category === 'home') {
          window.location.hash = '#/';
        } else if (category === 'quienes-somos') {
          window.location.hash = '#/quienes-somos';
        } else if (category === 'contacto') {
          window.location.hash = '#/contacto';
        } else if (category === 'feeds-rss') {
          window.location.hash = '#/feeds-rss';
        } else {
          window.location.hash = '#/categoria/' + category;
        }
      });
    });

    // Buscador
    elements.searchButton.addEventListener('click', executeSearch);
    elements.searchInput.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') executeSearch();
    });

    // Suscripción Newsletter
    elements.newsletterForm.addEventListener('submit', (e) => {
      e.preventDefault();
      alert('¡Gracias por suscribirte al newsletter de Pehuenia Online!');
      elements.newsletterForm.reset();
    });
  }

  function showSection(sectionName) {
    Object.keys(elements.sections).forEach(key => {
      if (key === sectionName) {
        elements.sections[key].classList.add('active');
      } else {
        elements.sections[key].classList.remove('active');
      }
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleRoute() {
    const hash = window.location.hash || '#/';
    
    // Quitar active de todos los links
    document.querySelectorAll('[data-category]').forEach(l => l.classList.remove('active'));
    document.querySelectorAll('.dropdown-trigger').forEach(l => l.classList.remove('active'));

    // Restaurar SEO por defecto en caso de salir de un detalle
    document.title = "PEHUENIA ONLINE - Noticias de Villa Pehuenia y Moquehue";
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) {
      metaDesc.setAttribute('content', "Diario digital de Villa Pehuenia y Moquehue. Noticias locales, provinciales, nacionales, deportes, clima e información turística.");
    }

    if (hash === '#/' || hash === '#') {
      const homeLink = document.querySelector('[data-category="home"]');
      if (homeLink) homeLink.classList.add('active');
      showSection('home');
    } else if (hash === '#/quienes-somos') {
      const qsLink = document.querySelector('[data-category="quienes-somos"]');
      if (qsLink) qsLink.classList.add('active');
      showQuienesSomos();
    } else if (hash === '#/contacto') {
      const cLink = document.querySelector('[data-category="contacto"]');
      if (cLink) cLink.classList.add('active');
      showContacto();
    } else if (hash === '#/feeds-rss') {
      const feedsLink = document.querySelector('[data-category="feeds-rss"]');
      if (feedsLink) feedsLink.classList.add('active');
      showFeedsRSSPage();
    } else if (hash.startsWith('#/categoria/')) {
      const categorySlug = hash.replace('#/categoria/', '');
      const catLink = document.querySelector(`[data-category="${categorySlug}"]`);
      if (catLink) {
        catLink.classList.add('active');
        const parentDropdown = catLink.closest('.dropdown');
        if (parentDropdown) {
          const trigger = parentDropdown.querySelector('.dropdown-trigger');
          if (trigger) trigger.classList.add('active');
        }
      }
      showCategoryPage(categorySlug);
    } else if (hash.startsWith('#/noticia/')) {
      const noticiaId = hash.replace('#/noticia/', '');
      showArticleDetail(noticiaId);
    } else {
      showSection('home');
    }
  }

  // ==========================================
  // CARGA DE DATOS DE API (FRONTEND)
  // ==========================================

  // Ticker de Noticias de Última Hora
  function renderTickerNoticias(noticias) {
    if (!elements.tickerTrack) return;
    if (!noticias || noticias.length === 0) {
      elements.tickerTrack.innerHTML = '<span>Bienvenido a Pehuenia Online - Diario Digital de la Cordillera</span>';
      return;
    }

    elements.tickerTrack.innerHTML = '';
    noticias.forEach(noticia => {
      const span = document.createElement('span');
      span.textContent = noticia.titulo;
      span.addEventListener('click', () => { window.location.hash = '#/noticia/' + noticia.id; });
      elements.tickerTrack.appendChild(span);
    });
  }

  async function fetchNoticiasTicker() {
    try {
      const res = await fetch('/api/noticias?limite=8');
      const noticias = await res.json();
      renderTickerNoticias(noticias);
    } catch (error) {
      console.error('Error al cargar noticias del ticker:', error);
      elements.tickerTrack.innerHTML = '<span>Manténgase informado con Pehuenia Online</span>';
    }
  }

  // Grid del Hero
  function renderHeroNoticias(noticias) {
    if (!elements.heroGrid) return;
    const validas = (noticias || []).filter(n => n && n.imagen_url);
    if (validas.length === 0) {
      elements.heroGrid.innerHTML = '<div class="no-news-message">No hay noticias publicadas actualmente.</div>';
      return;
    }

    elements.heroGrid.innerHTML = '';
    elements.heroGrid.appendChild(createHeroItemMarkup(validas[0], 'large', true));
    if (validas[1]) elements.heroGrid.appendChild(createHeroItemMarkup(validas[1], 'medium', false));
    if (validas[2]) elements.heroGrid.appendChild(createHeroItemMarkup(validas[2], 'small', false));
  }

  async function fetchNoticiasHero() {
    try {
      const res = await fetch('/api/noticias?limite=3');
      const noticias = await res.json();
      renderHeroNoticias(noticias);
    } catch (error) {
      console.error('Error al cargar noticias del Hero:', error);
      elements.heroGrid.innerHTML = '<div class="no-news-message">Error al cargar la portada.</div>';
    }
  }

  function createHeroItemMarkup(noticia, sizeClass, isPrimary = false) {
    const item = document.createElement('div');
    item.className = `hero-item ${sizeClass}`;
    
    const rawImg = noticia.imagen_url || '';
    const targetWidth = isPrimary ? 800 : 480;
    const imagen = getOptimizedImageUrl(rawImg, targetWidth);
    const rawFallback = sanitizeTextForAttr(extractRawImageUrl(rawImg));
    
    const fechaFormateada = new Date(noticia.fecha).toLocaleDateString('es-AR');
    // Las 3 noticias del Hero son visibles above-the-fold: evitar loading="lazy" en portada inicial
    const imgAttributes = isPrimary
      ? `fetchpriority="high" decoding="async"`
      : `decoding="async"`;

    item.innerHTML = `
      <img src="${imagen}" data-raw-src="${rawFallback}" alt="${sanitizeTextForAttr(noticia.titulo)}" ${imgAttributes}>
      <div class="hero-overlay">
        <span class="hero-category">${noticia.categoria_name || noticia.categoria_nombre || ''}</span>
        <h3 class="hero-title">${noticia.titulo}</h3>
        <span class="hero-meta">${fechaFormateada} | Lecturas: ${noticia.visitas}</span>
      </div>
    `;

    item.addEventListener('click', () => { window.location.hash = '#/noticia/' + noticia.id; });
    return item;
  }

  function crearBloqueCategoriaHome(cat, noticias, orderIdx, isFirstCategory) {
    const conPortada = (noticias || []).filter(n => n && n.imagen_url);
    if (conPortada.length === 0) return null;

    const diseno = cat.diseno_home || 'grid';
    let span = 3;
    if (diseno === 'list') span = 1;

    const sectionBlock = document.createElement('section');
    sectionBlock.className = `category-block cat-block-span-${span}`;
    sectionBlock.innerHTML = `<h2 class="category-title" style="border-left: 4px solid var(--color-orange); padding-left: 10px; cursor: pointer; display: inline-block; transition: var(--transition-ease);">${cat.nombre}</h2>`;

    const titleEl = sectionBlock.querySelector('.category-title');
    if (titleEl) {
      titleEl.addEventListener('click', () => {
        window.location.hash = '#/categoria/' + cat.slug;
      });
    }

    const postsContainer = document.createElement('div');
    const isCardEager = (idx) => Boolean(isFirstCategory && idx < 3);

    if (diseno === 'carousel') {
      postsContainer.className = 'posts-carousel';
      conPortada.forEach((noticia, idx) => postsContainer.appendChild(createPostCardMarkup(noticia, isCardEager(idx))));
    } else if (diseno === 'list') {
      postsContainer.className = 'posts-list';
      conPortada.forEach((noticia, idx) => postsContainer.appendChild(createPostListRowMarkup(noticia, isCardEager(idx))));
    } else if (diseno === 'featured') {
      postsContainer.className = 'posts-featured-layout';
      postsContainer.appendChild(createPostCardMarkup(conPortada[0], isCardEager(0)));
      if (conPortada.length > 1) {
        const listCol = document.createElement('div');
        listCol.className = 'posts-list';
        conPortada.slice(1).forEach((noticia, idx) => listCol.appendChild(createPostListRowMarkup(noticia, isCardEager(idx + 1))));
        postsContainer.appendChild(listCol);
      }
    } else if (diseno === 'mosaic') {
      postsContainer.className = 'posts-mosaic-layout';
      conPortada.forEach((noticia, idx) => postsContainer.appendChild(createPostCardMarkup(noticia, isCardEager(idx))));
    } else if (diseno === 'large-image') {
      postsContainer.className = 'posts-large-image-layout';
      conPortada.forEach((noticia, idx) => postsContainer.appendChild(createPostLargeImageMarkup(noticia, isCardEager(idx))));
    } else if (diseno === 'title-overlay') {
      postsContainer.className = 'posts-title-overlay-layout';
      conPortada.forEach((noticia, idx) => postsContainer.appendChild(createPostTitleOverlayMarkup(noticia, isCardEager(idx))));
    } else if (diseno === 'carousel-infinite') {
      postsContainer.className = 'posts-carousel-infinite-container';
      const wrapper = document.createElement('div');
      wrapper.className = 'posts-carousel-infinite-wrapper';
      const track = document.createElement('div');
      track.className = 'posts-carousel-infinite-track';
      conPortada.forEach((noticia, idx) => track.appendChild(createPostCarouselInfiniteMarkup(noticia, isCardEager(idx))));
      wrapper.appendChild(track);
      postsContainer.appendChild(wrapper);
    } else if (diseno === 'grid-2col') {
      postsContainer.className = 'posts-grid-2col';
      conPortada.forEach((noticia, idx) => postsContainer.appendChild(createPostCardMarkup(noticia, isCardEager(idx))));
    } else {
      postsContainer.className = 'posts-grid';
      conPortada.forEach((noticia, idx) => postsContainer.appendChild(createPostCardMarkup(noticia, isCardEager(idx))));
    }

    sectionBlock.appendChild(postsContainer);

    const adPositions = [`banner_cat_${cat.slug}`, `banner_cat_${cat.id}`, `P-Cat-${orderIdx}`];
    const adBlock = document.createElement('div');
    adBlock.className = 'ad-banner-category';
    adBlock.dataset.adPositions = adPositions.join(',');
    adBlock.style.display = 'none';
    if (publicidadesCargadas.length > 0) {
      const adsCategoria = obtenerTodasPublicidadesParaPosicion(adPositions);
      if (adsCategoria.length > 0) {
        renderizarBloquePublicidad(adBlock, adsCategoria, 'ad-banner-category');
      }
    }

    return { sectionBlock, adBlock };
  }

  let homeCategoriesRenderToken = 0;

  function renderHomeLeftCategories(categoryResults) {
    const container = document.getElementById('dynamic-home-categories');
    if (!container) return;

    const renderToken = ++homeCategoriesRenderToken;
    adsGeneradosGridCount = 0;
    container.innerHTML = '';

    const validSections = [];
    (categoryResults || []).forEach(({ cat, noticias }) => {
      const conPortada = (noticias || []).filter(n => n && n.imagen_url);
      if (conPortada.length > 0) {
        validSections.push({ cat, noticias: conPortada });
      }
    });

    const immediateCount = Math.min(2, validSections.length);
    for (let i = 0; i < immediateCount; i++) {
      const built = crearBloqueCategoriaHome(validSections[i].cat, validSections[i].noticias, i + 1, i === 0);
      if (built) {
        container.appendChild(built.sectionBlock);
        container.appendChild(built.adBlock);
      }
    }

    if (validSections.length > immediateCount) {
      const schedule = window.requestAnimationFrame || ((cb) => setTimeout(cb, 16));
      schedule(() => {
        if (renderToken !== homeCategoriesRenderToken) return;
        const frag = document.createDocumentFragment();
        for (let i = immediateCount; i < validSections.length; i++) {
          const built = crearBloqueCategoriaHome(validSections[i].cat, validSections[i].noticias, i + 1, false);
          if (built) {
            frag.appendChild(built.sectionBlock);
            frag.appendChild(built.adBlock);
          }
        }
        container.appendChild(frag);
        initInfiniteCarousels();
      });
    } else {
      initInfiniteCarousels();
    }
  }

  // Cargar categorías y renderizarlas en paralelo (respaldo)
  async function fetchNoticiasHomeCategorias() {
    const container = document.getElementById('dynamic-home-categories');
    if (!container) return;
    container.innerHTML = '<div class="shimmer-placeholder" style="height:200px"></div>';

    try {
      const catRes = await fetch('/api/categorias');
      const categorias = await catRes.json();

      const categoriasHome = categorias.filter(c => c.slug !== 'quienes-somos' && c.slug !== 'contacto' && c.posicion_home !== 'derecha');
      categoriasHome.sort((a, b) => (a.orden || 0) - (b.orden || 0) || a.id - b.id);

      const newsPromises = categoriasHome.map(async (cat) => {
        const limite = cat.limite_home || 3;
        try {
          const resNews = await fetch(`/api/noticias?categoria=${cat.slug}&limite=${limite}`);
          const noticias = await resNews.json();
          return { cat, noticias };
        } catch (e) {
          console.error(`Error al cargar noticias de ${cat.slug}:`, e);
          return { cat, noticias: [] };
        }
      });

      const categoryResults = await Promise.all(newsPromises);
      renderHomeLeftCategories(categoryResults);
    } catch (err) {
      console.error('Error al cargar noticias de categorías dinámicas:', err);
      container.innerHTML = '<p class="text-muted">Error al cargar la portada del diario.</p>';
    }
  }

  function renderGrid(container, noticias) {
    container.innerHTML = '';
    const conPortada = (noticias || []).filter(n => n && n.imagen_url);
    if (conPortada.length === 0) {
      container.innerHTML = '<p class="text-muted">No hay noticias en esta sección.</p>';
      return;
    }

    conPortada.forEach(noticia => {
      const card = document.createElement('div');
      card.className = 'post-card';
      
      const rawImg = noticia.imagen_url;
      const imagen = getOptimizedImageUrl(rawImg, 480);
      const rawFallback = sanitizeTextForAttr(extractRawImageUrl(rawImg));
      const fecha = new Date(noticia.fecha).toLocaleDateString('es-AR');
      const copete = noticia.resumen || noticia.copete || (noticia.contenido ? noticia.contenido.replace(/<[^>]*>/g, '').slice(0, 100) + '...' : '');

      card.innerHTML = `
        <div class="post-card-thumb">
          <img src="${imagen}" data-raw-src="${rawFallback}" alt="${sanitizeTextForAttr(noticia.titulo)}" loading="lazy" decoding="async">
        </div>
        <div class="post-card-body">
          <span class="post-card-category">${noticia.categoria_name}</span>
          <h3 class="post-card-title">${noticia.titulo}</h3>
          <p class="post-card-excerpt">${copete}</p>
          <div class="post-card-meta">
            <span>${fecha}</span>
            <span><i class="fa-regular fa-eye"></i> ${noticia.visitas}</span>
          </div>
        </div>
      `;
      card.addEventListener('click', () => { window.location.hash = '#/noticia/' + noticia.id; });
      container.appendChild(card);
    });
  }

  function renderList(container, noticias) {
    container.innerHTML = '';
    const conPortada = (noticias || []).filter(n => n && n.imagen_url);
    if (conPortada.length === 0) {
      container.innerHTML = '<p class="text-muted">No hay novedades.</p>';
      return;
    }

    conPortada.forEach(noticia => {
      const item = document.createElement('div');
      item.className = 'post-list-item';
      
      const rawImg = noticia.imagen_url;
      const imagen = getOptimizedImageUrl(rawImg, 480);
      const rawFallback = sanitizeTextForAttr(extractRawImageUrl(rawImg));
      const fecha = new Date(noticia.fecha).toLocaleDateString('es-AR');

      item.innerHTML = `
        <div class="post-list-thumb">
          <img src="${imagen}" data-raw-src="${rawFallback}" alt="${sanitizeTextForAttr(noticia.titulo)}" loading="lazy" decoding="async">
        </div>
        <div class="post-list-content">
          <h4 class="post-list-title">${noticia.titulo}</h4>
          <span class="post-list-meta">${fecha}</span>
        </div>
      `;
      item.addEventListener('click', () => { window.location.hash = '#/noticia/' + noticia.id; });
      container.appendChild(item);
    });
  }

  // ==========================================
  // REPRODUCTORES DE AUDIO (RADIO STREAMING)
  // ==========================================

  async function fetchReproductoresAudio() {
    try {
      const res = await fetch('/api/reproductores');
      state.reproductores = await res.json();
      renderReproductores();
    } catch (error) {
      elements.audioContainer.innerHTML = '<p>Error al cargar streams de radio.</p>';
    }
  }

  function renderReproductores() {
    elements.audioContainer.innerHTML = '';
    
    if (state.reproductores.length === 0) {
      elements.audioContainer.innerHTML = '<p class="text-muted">No hay radios configuradas.</p>';
      return;
    }

    state.reproductores.forEach(radio => {
      const isPlaying = state.currentAudioId === radio.id;
      const card = document.createElement('div');
      card.className = 'audio-player-card';
      
      card.innerHTML = `
        <div class="audio-info">
          <span class="audio-title">${radio.nombre}</span>
          <span class="audio-status ${isPlaying ? 'playing' : ''}">${isPlaying ? 'Escuchando en vivo' : 'Desconectado'}</span>
        </div>
        <button class="audio-btn" data-id="${radio.id}">
          <i class="fa-solid ${isPlaying ? 'fa-pause' : 'fa-play'}"></i>
        </button>
      `;

      const btn = card.querySelector('.audio-btn');
      btn.addEventListener('click', () => handleAudioPlay(radio.id, radio.url_stream));
      
      elements.audioContainer.appendChild(card);
    });
  }

  function handleAudioPlay(radioId, urlStream) {
    // Si ya se está reproduciendo ESTA radio, la pausamos
    if (state.currentAudioId === radioId) {
      state.currentAudio.pause();
      state.currentAudio = null;
      state.currentAudioId = null;
      renderReproductores();
      return;
    }

    // Si hay otra radio reproduciéndose, la detenemos
    if (state.currentAudio) {
      state.currentAudio.pause();
    }

    // Creamos y reproducimos el nuevo audio
    console.log(`Conectando al stream: ${urlStream}`);
    
    // Mockeamos el reproductor de audio real si el stream es de ejemplo para evitar bloqueos
    let streamUrlToPlay = urlStream;
    if (urlStream.includes('stream.server.com')) {
      // Stream de radio público y real de ejemplo (Icecast de prueba o stream libre)
      streamUrlToPlay = 'https://stream.zeno.fm/f378w22129duv'; // URL real de stream musical
    }

    try {
      state.currentAudio = new Audio(streamUrlToPlay);
      state.currentAudio.play();
      state.currentAudioId = radioId;
      renderReproductores();
      
      state.currentAudio.addEventListener('error', (e) => {
        console.error('Error en el stream de audio, reintentando con fallback...');
        alert('El stream de audio no está disponible en este momento.');
        state.currentAudio = null;
        state.currentAudioId = null;
        renderReproductores();
      });
    } catch (err) {
      console.error(err);
    }
  }

  // ==========================================
  // NAVEGACIÓN Y DETALLES DE PÁGINA
  // ==========================================

  // Vista de Categoría Completa
  async function showCategoryPage(categorySlug) {
    showSection('category');

    // Reutilizar categorías ya cargadas y pre-renderizar notas del bundle para respuesta 0ms
    const knownCat = (state.categorias || []).find((c) => c.slug === categorySlug);
    if (knownCat) {
      elements.categoryPageTitle.textContent = knownCat.nombre;
    }

    let preRenderedCount = 0;
    if (state.homeBundle) {
      const allSections = [...(state.homeBundle.homeLeft || []), ...(state.homeBundle.homeRight || [])];
      const matchSec = allSections.find((s) => s.cat && s.cat.slug === categorySlug);
      if (matchSec && Array.isArray(matchSec.noticias) && matchSec.noticias.length > 0) {
        if (matchSec.cat && matchSec.cat.nombre) {
          elements.categoryPageTitle.textContent = matchSec.cat.nombre;
        }
        renderCategoryGrid(matchSec.noticias);
        preRenderedCount = matchSec.noticias.length;
      }
    }

    if (preRenderedCount === 0) {
      elements.gridCategoryPosts.innerHTML = '<div class="shimmer-placeholder" style="height:250px; grid-column:1/4"></div>';
    }

    try {
      let categorias = state.categorias;
      let noticias;
      if (!Array.isArray(categorias) || categorias.length === 0) {
        const [catRes, res] = await Promise.all([
          fetch('/api/categorias'),
          fetch(`/api/noticias?categoria=${encodeURIComponent(categorySlug)}&limite=20`)
        ]);
        [categorias, noticias] = await Promise.all([catRes.json(), res.json()]);
        state.categorias = Array.isArray(categorias) ? categorias : [];
      } else {
        const res = await fetch(`/api/noticias?categoria=${encodeURIComponent(categorySlug)}&limite=20`);
        noticias = await res.json();
      }

      const catObj = (categorias || []).find((c) => c.slug === categorySlug);
      elements.categoryPageTitle.textContent = catObj ? catObj.nombre : categorySlug.toUpperCase();

      renderCategoryGrid(noticias);
    } catch (error) {
      if (preRenderedCount === 0) {
        elements.gridCategoryPosts.innerHTML = '<p>Error al cargar las noticias de esta sección.</p>';
      }
    }
  }

  function renderCategoryGrid(noticias) {
    elements.gridCategoryPosts.className = 'posts-grid-category-2col'; // Forzar 2 columnas
    elements.gridCategoryPosts.innerHTML = '';
    
    const conPortada = (noticias || []).filter(n => n && n.imagen_url);
    if (conPortada.length === 0) {
      elements.gridCategoryPosts.innerHTML = '<p class="text-muted" style="grid-column: 1/3; text-align: center; padding: 40px 0;">No hay noticias publicadas en esta categoría actualmente.</p>';
      return;
    }

    conPortada.forEach(noticia => {
      const card = document.createElement('div');
      card.className = 'post-card-horizontal';
      
      const rawImg = noticia.imagen_url;
      const imagen = getOptimizedImageUrl(rawImg, 480);
      const rawFallback = sanitizeTextForAttr(extractRawImageUrl(rawImg));
      const fecha = new Date(noticia.fecha).toLocaleDateString('es-AR');
      const copete = noticia.resumen || noticia.copete || (noticia.contenido ? noticia.contenido.replace(/<[^>]*>/g, '').slice(0, 150) + '...' : '');

      card.innerHTML = `
        <div class="post-card-horizontal-thumb">
          <img src="${imagen}" data-raw-src="${rawFallback}" alt="${sanitizeTextForAttr(noticia.titulo)}" loading="lazy" decoding="async">
        </div>
        <div class="post-card-horizontal-body">
          <div>
            <span class="post-card-horizontal-category" style="color: var(--color-orange);">${noticia.categoria_nombre || noticia.categoria_name}</span>
            <h3 class="post-card-horizontal-title">${noticia.titulo}</h3>
            <p class="post-card-horizontal-excerpt">${copete}</p>
          </div>
          <div class="post-card-horizontal-meta">
            <span>${fecha}</span>
            <span><i class="fa-regular fa-eye"></i> ${noticia.visitas}</span>
          </div>
        </div>
      `;
      card.addEventListener('click', () => { window.location.hash = '#/noticia/' + noticia.id; });
      elements.gridCategoryPosts.appendChild(card);
    });
  }

  // Mostrar Artículo Completo
  async function showArticleDetail(noticiaId) {
    showSection('detail');
    elements.articleDetailContent.innerHTML = '<div class="shimmer-placeholder" style="height:400px"></div>';
    
    try {
      const res = await fetch(`/api/noticias/${noticiaId}`);
      if (!res.ok) throw new Error();
      const noticia = await res.json();
      
      // Actualizar SEO dinámicamente
      document.title = `${noticia.titulo} | PEHUENIA ONLINE`;
      const copete = noticia.copete || noticia.contenido.replace(/<[^>]*>/g, '').slice(0, 150) + '...';
      const metaDesc = document.querySelector('meta[name="description"]');
      if (metaDesc) {
        metaDesc.setAttribute('content', copete);
      }

      const rawImg = noticia.imagen_url || '';
      const imagen = getOptimizedImageUrl(rawImg, 800);
      const rawFallback = sanitizeTextForAttr(extractRawImageUrl(rawImg));
      const fecha = new Date(noticia.fecha).toLocaleDateString('es-AR', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
      
      const esVideoSinLinks = noticia.url_original && (
        String(noticia.url_original).startsWith('tg-video:') ||
        /t\.me|telegram\.me|telegram\.dog|^tg:/i.test(String(noticia.url_original))
      );
      let badgeHtml = (noticia.url_original && !esVideoSinLinks)
        ? `<span class="editorial-tag"><a href="${noticia.url_original}" target="_blank" rel="noopener"><i class="fa-solid fa-link"></i> Fuente Original</a></span>`
        : '';
      const tieneVideoEmbebido = noticia.contenido && String(noticia.contenido).includes('tgvn-video-stage');
      const mainImageHtml = (tieneVideoEmbebido || !imagen)
        ? ''
        : `<div class="article-main-image">
          <img src="${imagen}" data-raw-src="${rawFallback}" alt="${sanitizeTextForAttr(noticia.titulo)}" fetchpriority="high" decoding="async">
        </div>`;

      elements.articleDetailContent.innerHTML = `
        <div class="article-header">
          <div class="article-meta-top">
            <span>${noticia.categoria_name}</span>
            ${badgeHtml}
          </div>
          <h1 class="article-title">${noticia.titulo}</h1>
          <div class="article-meta-bottom" style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px;">
            <div style="display: flex; gap: 16px; align-items: center; flex-wrap: wrap;">
              <div class="article-author-info">
                <i class="fa-regular fa-user"></i>
                <span>${noticia.autor}</span>
              </div>
              <span><i class="fa-regular fa-calendar"></i> ${fecha} | Lecturas: ${noticia.visitas}</span>
            </div>
            <button class="btn-share" id="btn-share-link" style="background-color: var(--color-orange); color: white; border: none; padding: 8px 16px; border-radius: var(--border-radius-sm); font-size: 0.75rem; cursor: pointer; display: flex; align-items: center; gap: 8px; font-weight: 600; transition: var(--transition-ease);">
              <i class="fa-solid fa-share-nodes"></i> Compartir noticia
            </button>
          </div>
        </div>
        
        ${mainImageHtml}
        
        <div class="article-body">
          ${noticia.contenido}
        </div>

        <!-- Sección: Te puede interesar (2 de la categoría + 1 relacionada por tema) -->
        <section class="article-related-section">
          <div class="article-related-header">
            <h3>Te puede interesar</h3>
          </div>
          <div class="article-related-grid" id="article-related-grid">
            <div class="shimmer-placeholder" style="height: 140px;"></div>
            <div class="shimmer-placeholder" style="height: 140px;"></div>
            <div class="shimmer-placeholder" style="height: 140px;"></div>
          </div>
        </section>

        <!-- Botón: Subir al inicio y ver menú -->
        <div class="article-footer-actions">
          <button class="btn-article-scroll-top" id="btn-article-scroll-top" aria-label="Volver arriba y ver menú">
            <i class="fa-solid fa-arrow-up"></i> Subir al inicio y ver menú
          </button>
        </div>
      `;
      
      // Configurar evento para copiar enlace
      const shareBtn = elements.articleDetailContent.querySelector('#btn-share-link');
      if (shareBtn) {
        shareBtn.addEventListener('click', () => {
          navigator.clipboard.writeText(window.location.href);
          
          const originalContent = shareBtn.innerHTML;
          shareBtn.innerHTML = '<i class="fa-solid fa-check"></i> ¡Copiado!';
          shareBtn.style.backgroundColor = '#2ec4b6';
          setTimeout(() => {
            shareBtn.innerHTML = originalContent;
            shareBtn.style.backgroundColor = 'var(--color-orange)';
          }, 2000);
        });
      }

      // Configurar botón para subir al inicio y ver menú
      const scrollTopBtn = elements.articleDetailContent.querySelector('#btn-article-scroll-top');
      if (scrollTopBtn) {
        scrollTopBtn.addEventListener('click', () => {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        });
      }

      // Cargar noticias recomendadas (2 de la misma categoría + 1 relacionada por tema)
      cargarNoticiasRecomendadas(noticia);

      // Actualizar contadores del Home de forma transparente
      fetchNoticiasTicker();
    } catch (error) {
      elements.articleDetailContent.innerHTML = '<p>Error al cargar el artículo.</p>';
    }
  }

  // Carga de las 3 recomendaciones al pie del artículo
  async function cargarNoticiasRecomendadas(noticiaActual) {
    const container = document.getElementById('article-related-grid');
    if (!container) return;

    try {
      // 1. Obtener noticias de la misma categoría y noticias generales
      const [resCat, resGen] = await Promise.all([
        fetch(`/api/noticias?categoria=${encodeURIComponent(noticiaActual.categoria_slug || '')}&limite=15`),
        fetch(`/api/noticias?limite=30`)
      ]);
      
      const noticiasCat = await resCat.json();
      const noticiasGen = await resGen.json();

      // Filtrar la noticia actual
      const otrasDeCategoria = (Array.isArray(noticiasCat) ? noticiasCat : []).filter(n => n.id !== noticiaActual.id);
      const todasOtras = (Array.isArray(noticiasGen) ? noticiasGen : []).filter(n => n.id !== noticiaActual.id);

      // 2. Extraer palabras clave del título para encontrar la relacionada por tema
      const stopwords = new Set([
        'para', 'como', 'sobre', 'este', 'esta', 'estos', 'estas', 'desde', 'hasta', 'entre',
        'hacia', 'segun', 'contra', 'donde', 'cuando', 'quien', 'porque', 'villa', 'pehuenia',
        'moquehue', 'neuquen', 'nuevo', 'nueva', 'noticia', 'diario', 'online', 'anos', 'tras',
        'gran', 'mas', 'menos', 'pero', 'sino', 'ante', 'bajo', 'cabe', 'mediante', 'durante'
      ]);

      const palabrasClave = (noticiaActual.titulo || '')
        .toLowerCase()
        .replace(/[^\w\sáéíóúüñ]/g, ' ')
        .split(/\s+/)
        .filter(w => w.length >= 4 && !stopwords.has(w));

      // 3. Seleccionar las 2 noticias actualizadas de la misma categoría
      const seleccionadas = [];
      const seleccionadasIds = new Set([noticiaActual.id]);

      // Primeras 2 de la categoría
      for (const n of otrasDeCategoria) {
        if (seleccionadas.length < 2) {
          seleccionadas.push({ ...n, esRelacionadaTema: false });
          seleccionadasIds.add(n.id);
        }
      }

      // Si no hubo suficientes de la misma categoría, rellenar de generales
      if (seleccionadas.length < 2) {
        for (const n of todasOtras) {
          if (seleccionadas.length < 2 && !seleccionadasIds.has(n.id)) {
            seleccionadas.push({ ...n, esRelacionadaTema: false });
            seleccionadasIds.add(n.id);
          }
        }
      }

      // 4. Buscar 1 noticia relacionada por tema (que no esté ya seleccionada)
      let mejorRelacionada = null;
      let maxCoincidencias = 0;

      for (const n of todasOtras) {
        if (seleccionadasIds.has(n.id)) continue;

        const textoABuscar = `${n.titulo || ''} ${n.copete || ''}`.toLowerCase();
        let coincidencias = 0;

        for (const kw of palabrasClave) {
          if (textoABuscar.includes(kw)) {
            coincidencias++;
          }
        }

        if (coincidencias > maxCoincidencias) {
          maxCoincidencias = coincidencias;
          mejorRelacionada = n;
        }
      }

      // Si no encontramos una con palabras clave, tomar la siguiente más relevante/reciente
      if (!mejorRelacionada) {
        mejorRelacionada = todasOtras.find(n => !seleccionadasIds.has(n.id));
      }

      if (mejorRelacionada) {
        seleccionadas.push({ 
          ...mejorRelacionada, 
          esRelacionadaTema: maxCoincidencias > 0 
        });
        seleccionadasIds.add(mejorRelacionada.id);
      }

      // 5. Renderizar las 3 tarjetas en el contenedor
      if (seleccionadas.length === 0) {
        const sec = document.querySelector('.article-related-section');
        if (sec) sec.style.display = 'none';
        return;
      }

      container.innerHTML = '';
      seleccionadas.filter(item => item && item.imagen_url).slice(0, 3).forEach(item => {
        const card = document.createElement('div');
        card.className = 'article-related-card';

        const rawImg = item.imagen_url;
        const imagen = getOptimizedImageUrl(rawImg, 480);
        const rawFallback = sanitizeTextForAttr(extractRawImageUrl(rawImg));
        const fecha = new Date(item.fecha).toLocaleDateString('es-AR');
        const badgeTexto = item.esRelacionadaTema ? 'Mismo tema' : (item.categoria_nombre || item.categoria_name || 'Noticia');
        const badgeClass = item.esRelacionadaTema ? 'article-related-badge badge-match' : 'article-related-badge';

        card.innerHTML = `
          <div class="article-related-thumb">
            <img src="${imagen}" data-raw-src="${rawFallback}" alt="${sanitizeTextForAttr(item.titulo)}" loading="lazy" decoding="async">
            <span class="${badgeClass}">${badgeTexto}</span>
          </div>
          <div class="article-related-body">
            <h4 class="article-related-title">${item.titulo}</h4>
            <div class="article-related-meta">
              <span><i class="fa-regular fa-calendar"></i> ${fecha}</span>
              ${item.visitas !== undefined ? `<span>• <i class="fa-regular fa-eye"></i> ${item.visitas}</span>` : ''}
            </div>
          </div>
        `;

        card.addEventListener('click', () => {
          window.location.hash = '#/noticia/' + item.id;
          window.scrollTo({ top: 0, behavior: 'smooth' });
        });

        container.appendChild(card);
      });

    } catch (err) {
      console.error('Error al cargar noticias recomendadas:', err);
      const sec = document.querySelector('.article-related-section');
      if (sec) sec.style.display = 'none';
    }
  }

  // Quienes Somos
  function showQuienesSomos() {
    showSection('detail');
    elements.articleDetailContent.innerHTML = `
      <div class="article-header">
        <h1 class="article-title">Quiénes Somos</h1>
      </div>
      <div class="article-body">
        <p><strong>Pehuenia Online</strong> es el primer diario digital interactivo de Villa Pehuenia y Moquehue, fundado con el objetivo de informar con veracidad, rapidez y profesionalismo sobre todos los hechos acontecidos en nuestra cordillera.</p>
        <p>Brindamos cobertura periodística local, provincial y nacional, promoviendo la difusión turística y cultural de nuestra zona, preservando la belleza natural del entorno y su identidad cordillerana.</p>
        <blockquote>"Comprometidos con el desarrollo y la voz de la comunidad de Villa Pehuenia Moquehue."</blockquote>
      </div>
    `;
  }

  // Contacto
  function showContacto() {
    showSection('detail');
    elements.articleDetailContent.innerHTML = `
      <div class="article-header">
        <h1 class="article-title">Contacto</h1>
      </div>
      <div class="article-body">
        <p>¿Tienes alguna primicia, consulta publicitaria o sugerencia? Ponte en contacto con nosotros.</p>
        <br>
        <form class="editorial-card" style="display:flex; flex-direction:column; gap:16px; border:1px solid var(--border-color); padding:24px; border-radius:var(--border-radius-md); background-color:var(--bg-secondary)" id="contact-form">
          <div style="display:flex; flex-direction:column; gap:4px">
            <label style="font-size:0.75rem; font-weight:700">Nombre Completo</label>
            <input type="text" style="padding:10px; border:1px solid var(--border-color); border-radius:var(--border-radius-sm); outline:none" required>
          </div>
          <div style="display:flex; flex-direction:column; gap:4px">
            <label style="font-size:0.75rem; font-weight:700">Email</label>
            <input type="email" style="padding:10px; border:1px solid var(--border-color); border-radius:var(--border-radius-sm); outline:none" required>
          </div>
          <div style="display:flex; flex-direction:column; gap:4px">
            <label style="font-size:0.75rem; font-weight:700">Mensaje</label>
            <textarea rows="5" style="padding:10px; border:1px solid var(--border-color); border-radius:var(--border-radius-sm); outline:none; resize:none" required></textarea>
          </div>
          <button type="submit" style="background-color:var(--color-primary); color:var(--text-light); border:none; padding:12px; font-weight:700; border-radius:var(--border-radius-md); cursor:pointer">Enviar Mensaje</button>
        </form>
      </div>
    `;
    
    setTimeout(() => {
      const cForm = document.getElementById('contact-form');
      if (cForm) {
        cForm.addEventListener('submit', (e) => {
          e.preventDefault();
          alert('¡Tu mensaje ha sido enviado! Nos comunicaremos a la brevedad.');
          cForm.reset();
        });
      }
    }, 100);
  }

  // Feeds RSS
  async function showFeedsRSSPage() {
    showSection('feeds');
    elements.feedsListContainer.innerHTML = '<div class="shimmer-placeholder" style="height:150px; width:100%"></div>';

    try {
      const catRes = await fetch('/api/categorias');
      const categorias = await catRes.json();

      if (!categorias || categorias.length === 0) {
        elements.feedsListContainer.innerHTML = '<p class="text-muted">No se encontraron categorías disponibles.</p>';
        return;
      }

      elements.feedsListContainer.innerHTML = '';
      categorias.forEach(cat => {
        const feedUrl = `${window.location.origin}/categoria/${cat.slug}/feed`;
        
        const card = document.createElement('div');
        card.className = 'editorial-card';
        card.style.cssText = 'display: flex; flex-direction: column; gap: 16px; border: 1px solid var(--border-color); padding: 20px; border-radius: var(--border-radius-md); background-color: var(--bg-secondary); align-items: stretch; margin-bottom: 16px;';
        
        card.innerHTML = `
          <div style="flex: 1; min-width: 0;">
            <h3 style="margin-top: 0; margin-bottom: 8px; font-size: 1.15rem; color: var(--text-dark); display: flex; align-items: center; gap: 8px;">
              <i class="fa-solid fa-rss" style="color: var(--color-orange);"></i> Feed: ${cat.nombre}
            </h3>
            <p class="text-muted" style="font-size: 0.85rem; margin-bottom: 12px;">
              Canal de noticias de la categoría <strong>${cat.nombre}</strong> completo con imágenes y artículos completos.
            </p>
            <div class="feed-url-input-container" style="display: flex; gap: 8px; align-items: center; width: 100%;">
              <input type="text" readonly value="${feedUrl}" style="flex: 1; padding: 10px; border: 1px solid var(--border-color); border-radius: var(--border-radius-sm); font-size: 0.85rem; background-color: var(--bg-primary); color: var(--text-dark); outline: none; font-family: monospace;" id="feed-input-${cat.slug}">
              <button class="btn-copy-feed" data-slug="${cat.slug}" style="background-color: var(--color-orange); color: white; border: none; padding: 10px 16px; font-weight: 700; border-radius: var(--border-radius-sm); cursor: pointer; display: flex; align-items: center; gap: 6px; transition: var(--transition-ease); white-space: nowrap; font-size: 0.85rem;">
                <i class="fa-regular fa-copy"></i> Copiar URL
              </button>
            </div>
          </div>
        `;
        
        elements.feedsListContainer.appendChild(card);
        
        const copyBtn = card.querySelector(`.btn-copy-feed[data-slug="${cat.slug}"]`);
        const inputEl = card.querySelector(`#feed-input-${cat.slug}`);
        if (copyBtn && inputEl) {
          copyBtn.addEventListener('click', () => {
            inputEl.select();
            inputEl.setSelectionRange(0, 99999);
            navigator.clipboard.writeText(feedUrl).then(() => {
              const origHtml = copyBtn.innerHTML;
              copyBtn.innerHTML = '<i class="fa-solid fa-check"></i> ¡Copiado!';
              copyBtn.style.backgroundColor = '#2ec4b6';
              setTimeout(() => {
                copyBtn.innerHTML = origHtml;
                copyBtn.style.backgroundColor = 'var(--color-orange)';
              }, 2000);
            }).catch(err => {
              console.error('Error al copiar URL: ', err);
            });
          });
        }
      });
    } catch (error) {
      console.error('Error loading feeds: ', error);
      elements.feedsListContainer.innerHTML = '<p class="text-muted">Error al cargar los canales RSS.</p>';
    }
  }

  // Búsqueda
  async function executeSearch() {
    const query = elements.searchInput.value.trim();
    if (!query) return;

    showSection('category');
    elements.categoryPageTitle.textContent = `Búsqueda: "${query}"`;
    elements.gridCategoryPosts.innerHTML = '<div class="shimmer-placeholder" style="height:250px; grid-column:1/4"></div>';

    try {
      const res = await fetch(`/api/noticias?limite=30&q=${encodeURIComponent(query)}`);
      const noticias = await res.json();
      const qLower = query.toLowerCase();
      const filtradas = (Array.isArray(noticias) ? noticias : []).filter((n) => {
        const text = `${n.titulo || ''} ${n.resumen || ''} ${n.copete || ''} ${n.contenido || ''}`.toLowerCase();
        return text.includes(qLower);
      });
      renderCategoryGrid(filtradas);
    } catch (error) {
      elements.gridCategoryPosts.innerHTML = '<p>Error al procesar la búsqueda.</p>';
    }
  }

  // ==========================================
  // WIDGETS AUXILIARES (CLIMA Y COTIZACIÓN)
  // ==========================================

  // Clima de Villa Pehuenia (delegado al widget adaptado en la columna derecha)
  async function setupWeather() {
    if (!elements.weatherTemp || !elements.weatherHum) return;
  }

  // Cotizaciones Financieras
  async function setupRates() {
    try {
      const res = await fetch('https://dolarapi.com/v1/dolares');
      const data = await res.json();
      
      const oficial = data.find(d => d.casa === 'oficial');
      const blue = data.find(d => d.casa === 'blue');
      
      if (oficial) elements.rateDolarOficial.textContent = `$${oficial.venta}`;
      if (blue) elements.rateDolarBlue.textContent = `$${blue.venta}`;
    } catch (error) {
      // Fallback
      elements.rateDolarOficial.textContent = `$1020`;
      elements.rateDolarBlue.textContent = `$1280`;
    }
  }

  // ==========================================
  // LÓGICA DE PUBLICIDAD (BANNERS Y POPUPS)
  // ==========================================
  let publicidadesCargadas = [];
  const adRotatorIntervals = new Map();

  async function fetchPublicidades() {
    try {
      const res = await fetch('/api/publicidades');
      publicidadesCargadas = await res.json();
      
      desplegarPublicidadesEstaticas();
      desplegarPopupPublicitario();
    } catch (err) {
      console.error('Error al cargar anuncios publicidades:', err);
    }
  }

  function parseUrlsPublicidad(raw) {
    if (!raw) return [];
    if (Array.isArray(raw)) return raw.filter(u => typeof u === 'string' && u.trim().length > 10);
    const text = String(raw).trim();
    if (!text) return [];

    // Caso 1: Si es un Data URI (Base64)
    if (text.startsWith('data:')) {
      if (text.includes('\n') || text.includes('|||')) {
        const parts = text.split(/\n|\|\|\|/).map(s => s.trim()).filter(Boolean);
        return parts.filter(p => p.length > 30);
      }
      return [text];
    }

    // Caso 2: Si tiene saltos de línea (\n) o delimitador (|||)
    if (text.includes('\n') || text.includes('|||')) {
      return text.split(/\n|\|\|\|/).map(s => s.trim()).filter(s => s.length > 5);
    }

    // Caso 3: Si contiene comas (puede ser lista de URLs o un base64 partido por coma previamente)
    if (text.includes(',')) {
      const parts = text.split(',').map(s => s.trim()).filter(Boolean);
      const reconstructed = [];
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        if (part.startsWith('data:') && i + 1 < parts.length && !parts[i + 1].startsWith('http') && !parts[i + 1].startsWith('/')) {
          reconstructed.push(part + ',' + parts[i + 1]);
          i++; // saltar payload
        } else if (part.startsWith('http') || part.startsWith('/') || part.startsWith('data:')) {
          reconstructed.push(part);
        }
      }
      if (reconstructed.length > 0) return reconstructed;
    }

    return [text];
  }

  function obtenerPublicidadParaPosicion(posicion) {
    const items = obtenerTodasPublicidadesParaPosicion(posicion);
    if (items.length === 0) return null;
    return items[Math.floor(Math.random() * items.length)];
  }

  function obtenerTodasPublicidadesParaPosicion(posiciones) {
    const tipos = Array.isArray(posiciones) ? posiciones : [posiciones];
    const matchingAds = publicidadesCargadas.filter(p => tipos.includes(p.tipo) && p.activo === 1);
    
    const items = [];
    matchingAds.forEach(ad => {
      if (!ad.url_archivo) return;
      const urls = parseUrlsPublicidad(ad.url_archivo);
      urls.forEach(url => {
        if (url && url.length > 10) {
          items.push({
            ...ad,
            url_archivo: url
          });
        }
      });
    });
    return items;
  }

  function createAdMarkup(ad) {
    if (!ad || !ad.url_archivo) return '';
    
    const mediaHtml = ad.formato === 'video' 
      ? `<video src="${ad.url_archivo}" autoplay loop muted playsinline></video>`
      : `<img src="${ad.url_archivo}" alt="${ad.nombre || 'Anuncio'}" loading="lazy" decoding="async">`;

    return `
      <a href="${ad.url_destino}" target="_blank" class="ad-link">
        ${mediaHtml}
      </a>
    `;
  }

  function renderizarBloquePublicidad(container, items, baseClass = '') {
    if (!container) return;
    
    // Limpiar temporizador previo si existe para este contenedor
    if (adRotatorIntervals.has(container)) {
      clearInterval(adRotatorIntervals.get(container));
      adRotatorIntervals.delete(container);
    }

    // Filtrar items para asegurar que tienen URL válida y con contenido real
    const validItems = (items || []).filter(item => {
      if (!item || !item.url_archivo) return false;
      const u = item.url_archivo.trim();
      return u.length > 15 && (u.startsWith('http') || u.startsWith('/') || u.startsWith('data:image') || u.startsWith('data:video'));
    });

    if (validItems.length === 0) {
      container.style.display = 'none';
      container.innerHTML = '';
      return;
    }

    if (baseClass) container.className = baseClass;
    container.style.display = 'flex';

    if (validItems.length === 1) {
      container.innerHTML = createAdMarkup(validItems[0]);
      return;
    }

    // Múltiples anuncios/GIFs reales: Renderizar Rotador animado automático
    let activeIdx = 0;
    const rotator = document.createElement('div');
    rotator.className = 'ad-rotator-container';
    
    rotator.innerHTML = `
      ${validItems.map((ad, idx) => `
        <div class="ad-rotator-slide ${idx === 0 ? 'active' : ''}" data-idx="${idx}">
          ${createAdMarkup(ad)}
        </div>
      `).join('')}
      <div class="ad-rotator-dots">
        ${validItems.map((_, idx) => `<span class="ad-rotator-dot ${idx === 0 ? 'active' : ''}"></span>`).join('')}
      </div>
    `;

    container.innerHTML = '';
    container.appendChild(rotator);

    const slides = rotator.querySelectorAll('.ad-rotator-slide');
    const dots = rotator.querySelectorAll('.ad-rotator-dot');

    const nextSlide = () => {
      if (slides.length <= 1) return;
      slides[activeIdx].classList.remove('active');
      dots[activeIdx].classList.remove('active');
      activeIdx = (activeIdx + 1) % slides.length;
      slides[activeIdx].classList.add('active');
      dots[activeIdx].classList.add('active');
    };

    let intervalId = setInterval(nextSlide, 4500);
    adRotatorIntervals.set(container, intervalId);

    // Pausar al pasar el mouse
    rotator.addEventListener('mouseenter', () => clearInterval(intervalId));
    rotator.addEventListener('mouseleave', () => {
      clearInterval(intervalId);
      intervalId = setInterval(nextSlide, 4500);
      adRotatorIntervals.set(container, intervalId);
    });
  }

  function desplegarPublicidadesEstaticas() {
    // 1. Banner Superior de Cabecera
    const topAds = obtenerTodasPublicidadesParaPosicion(['P-Superior', 'P-Superior-Fino', 'banner_1200x200', 'banner_1200x100']);
    const topContainer = document.getElementById('ad-top-banner');
    if (topContainer) {
      const isLarge = topAds.some(a => a.tipo === 'P-Superior' || a.tipo === 'banner_1200x200');
      renderizarBloquePublicidad(topContainer, topAds, isLarge ? 'ad-banner-1200x200' : 'ad-banner-1200x100');
    }

    // 2. Banners del Sector Derecho / Lateral de 1 Columna:

    // 2.1. Debajo de Radios en Vivo (P3)
    const adsRadios = obtenerTodasPublicidadesParaPosicion(['lateral_radios', 'P-Radio', 'P3', 'banner_300x300']);
    const lateralRadiosEl = document.getElementById('ad-sidebar-radios');
    if (lateralRadiosEl) {
      renderizarBloquePublicidad(lateralRadiosEl, adsRadios, 'ad-banner-300x300');
    }

    // 2.2. Debajo de Policiales
    const adsPoliciales = obtenerTodasPublicidadesParaPosicion(['lateral_policiales', 'P-Lateral-Policiales']);
    const lateralPolicialesEl = document.getElementById('ad-sidebar-policiales');
    if (lateralPolicialesEl) {
      renderizarBloquePublicidad(lateralPolicialesEl, adsPoliciales, 'ad-banner-300x300');
    }

    // 2.3. Debajo de Clima Semanal
    const adsClima = obtenerTodasPublicidadesParaPosicion(['lateral_clima', 'P-Lateral-Clima']);
    const lateralClimaEl = document.getElementById('ad-sidebar-clima');
    if (lateralClimaEl) {
      renderizarBloquePublicidad(lateralClimaEl, adsClima, 'ad-banner-300x300');
    }

    // 2.4. Debajo de Mercados / Cotizaciones
    const adsMercados = obtenerTodasPublicidadesParaPosicion(['lateral_mercados', 'P-Lateral-Mercados']);
    const lateralMercadosEl = document.getElementById('ad-sidebar-mercados');
    if (lateralMercadosEl) {
      renderizarBloquePublicidad(lateralMercadosEl, adsMercados, 'ad-banner-300x300');
    }

    // 2.5. Debajo de Entretenimiento y Curiosidades
    const adsCuriosidades = obtenerTodasPublicidadesParaPosicion(['lateral_curiosidades', 'P-Lateral-Curiosidades']);
    const lateralCuriosidadesEl = document.getElementById('ad-sidebar-curiosidades');
    if (lateralCuriosidadesEl) {
      renderizarBloquePublicidad(lateralCuriosidadesEl, adsCuriosidades, 'ad-banner-300x300');
    }

    // 2.6. Debajo de Mascotas (P4)
    const adsMascotas = obtenerTodasPublicidadesParaPosicion(['lateral_mascotas', 'P-Lateral-Mascotas', 'P4']);
    const lateralMascotasEl = document.getElementById('ad-sidebar-mascotas');
    if (lateralMascotasEl) {
      renderizarBloquePublicidad(lateralMascotasEl, adsMascotas, 'ad-banner-300x300');
    }

    // 2.7. Debajo de Editorial / Opinión
    const adsEditorial = obtenerTodasPublicidadesParaPosicion(['lateral_editorial', 'P-Lateral-Editorial', 'P-Editorial']);
    const lateralEditorialEl = document.getElementById('ad-sidebar-editorial');
    if (lateralEditorialEl) {
      renderizarBloquePublicidad(lateralEditorialEl, adsEditorial, 'ad-banner-300x300');
    }

    // 3. Banners intercalados entre categorías del Home (poblados tras la carga diferida de publicidades)
    document.querySelectorAll('.ad-banner-category[data-ad-positions]').forEach((adEl) => {
      const positions = String(adEl.dataset.adPositions || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (positions.length === 0) return;
      const adsCategoria = obtenerTodasPublicidadesParaPosicion(positions);
      renderizarBloquePublicidad(adEl, adsCategoria, 'ad-banner-category');
    });
  }

  function desplegarPopupPublicitario() {
    const popupAd = obtenerPublicidadParaPosicion('popup');
    if (!popupAd) return;

    const overlay = document.getElementById('ad-popup-overlay');
    const body = document.getElementById('ad-popup-body');
    const closeBtn = document.getElementById('ad-popup-close');

    if (overlay && body && closeBtn) {
      const mediaHtml = popupAd.formato === 'video'
        ? `<video src="${popupAd.url_archivo}" autoplay loop muted playsinline></video>`
        : `<img src="${popupAd.url_archivo}" alt="${popupAd.nombre}" loading="lazy" decoding="async">`;

      body.innerHTML = `
        <a href="${popupAd.url_destino}" target="_blank">
          ${mediaHtml}
        </a>
      `;

      // Mostrar popup después de 1.5 segundos
      setTimeout(() => {
        overlay.classList.add('active');
      }, 1500);

      closeBtn.addEventListener('click', () => {
        overlay.classList.remove('active');
      });

      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) {
          overlay.classList.remove('active');
        }
      });
    }
  }

  // ==========================================
  // HELPERS DE MAQUETADO DE NOTICIAS
  // ==========================================
  function createPostCardMarkup(noticia, isEager = false) {
    const card = document.createElement('div');
    card.className = 'post-card';
    
    const rawImg = noticia.imagen_url || '';
    const imagen = getOptimizedImageUrl(rawImg, 480);
    const rawFallback = sanitizeTextForAttr(extractRawImageUrl(rawImg));
    const fecha = new Date(noticia.fecha).toLocaleDateString('es-AR');
    const copete = noticia.resumen || noticia.copete || (noticia.contenido ? noticia.contenido.replace(/<[^>]*>/g, '').slice(0, 100) + '...' : '');
    const imgLoadAttr = isEager ? 'decoding="async"' : 'loading="lazy" decoding="async"';

    card.innerHTML = `
      <div class="post-card-thumb">
        <img src="${imagen}" data-raw-src="${rawFallback}" alt="${sanitizeTextForAttr(noticia.titulo)}" ${imgLoadAttr}>
      </div>
      <div class="post-card-body">
        <span class="post-card-category" style="color: var(--color-orange);">${noticia.categoria_nombre || noticia.categoria_name}</span>
        <h3 class="post-card-title">${noticia.titulo}</h3>
        <p class="post-card-excerpt">${copete}</p>
        <div class="post-card-meta">
          <span>${fecha}</span>
          <span><i class="fa-regular fa-eye"></i> ${noticia.visitas}</span>
        </div>
      </div>
    `;
    card.addEventListener('click', () => { window.location.hash = '#/noticia/' + noticia.id; });
    return card;
  }

  function createPostListRowMarkup(noticia, isEager = false) {
    const item = document.createElement('div');
    item.className = 'post-list-item';
    
    const rawImg = noticia.imagen_url || '';
    const imagen = getOptimizedImageUrl(rawImg, 480);
    const rawFallback = sanitizeTextForAttr(extractRawImageUrl(rawImg));
    const fecha = new Date(noticia.fecha).toLocaleDateString('es-AR');
    const imgLoadAttr = isEager ? 'decoding="async"' : 'loading="lazy" decoding="async"';

    item.innerHTML = `
      <div class="post-list-thumb">
        <img src="${imagen}" data-raw-src="${rawFallback}" alt="${sanitizeTextForAttr(noticia.titulo)}" ${imgLoadAttr}>
      </div>
      <div class="post-list-content">
        <h4 class="post-list-title">${noticia.titulo}</h4>
        <span class="post-list-meta">${fecha}</span>
      </div>
    `;
    item.addEventListener('click', () => { window.location.hash = '#/noticia/' + noticia.id; });
    return item;
  }

  function createPostLargeImageMarkup(noticia, isEager = false) {
    const card = document.createElement('div');
    card.className = 'post-card-large-image';
    
    const rawImg = noticia.imagen_url || '';
    const imagen = getOptimizedImageUrl(rawImg, 480);
    const rawFallback = sanitizeTextForAttr(extractRawImageUrl(rawImg));
    const fecha = new Date(noticia.fecha).toLocaleDateString('es-AR');
    const imgLoadAttr = isEager ? 'decoding="async"' : 'loading="lazy" decoding="async"';

    card.innerHTML = `
      <img src="${imagen}" data-raw-src="${rawFallback}" alt="${sanitizeTextForAttr(noticia.titulo)}" ${imgLoadAttr}>
      <div class="post-card-large-image-body">
        <span class="post-card-category" style="color: var(--color-orange);">${noticia.categoria_nombre || noticia.categoria_name}</span>
        <h3 class="post-card-large-image-title">${noticia.titulo}</h3>
        <div class="post-card-large-image-meta">
          <span>${fecha} | <i class="fa-regular fa-eye"></i> ${noticia.visitas}</span>
        </div>
      </div>
    `;
    card.addEventListener('click', () => { window.location.hash = '#/noticia/' + noticia.id; });
    return card;
  }

  function createPostTitleOverlayMarkup(noticia, isEager = false) {
    const card = document.createElement('div');
    card.className = 'post-card-title-overlay';
    
    const rawImg = noticia.imagen_url || '';
    const imagen = getOptimizedImageUrl(rawImg, 480);
    const rawFallback = sanitizeTextForAttr(extractRawImageUrl(rawImg));
    const fecha = new Date(noticia.fecha).toLocaleDateString('es-AR');
    const imgLoadAttr = isEager ? 'decoding="async"' : 'loading="lazy" decoding="async"';

    card.innerHTML = `
      <img src="${imagen}" data-raw-src="${rawFallback}" alt="${sanitizeTextForAttr(noticia.titulo)}" ${imgLoadAttr}>
      <div class="post-card-title-overlay-content">
        <span class="post-card-title-overlay-cat">${noticia.categoria_nombre || noticia.categoria_name}</span>
        <h3 class="post-card-title-overlay-title">${noticia.titulo}</h3>
        <div class="post-card-title-overlay-meta">
          <span>${fecha} | <i class="fa-regular fa-eye"></i> ${noticia.visitas}</span>
        </div>
      </div>
    `;
    card.addEventListener('click', () => { window.location.hash = '#/noticia/' + noticia.id; });
    return card;
  }

  function createPostCarouselInfiniteMarkup(noticia, isEager = false) {
    const card = document.createElement('div');
    card.className = 'post-card-carousel-infinite';
    
    const rawImg = noticia.imagen_url || '';
    const imagen = getOptimizedImageUrl(rawImg, 480);
    const rawFallback = sanitizeTextForAttr(extractRawImageUrl(rawImg));
    const fecha = new Date(noticia.fecha).toLocaleDateString('es-AR');
    const imgLoadAttr = isEager ? 'decoding="async"' : 'loading="lazy" decoding="async"';

    card.innerHTML = `
      <div class="post-card-carousel-infinite-thumb">
        <img src="${imagen}" data-raw-src="${rawFallback}" alt="${sanitizeTextForAttr(noticia.titulo)}" ${imgLoadAttr}>
      </div>
      <div class="post-card-carousel-infinite-body">
        <div>
          <span class="post-card-category" style="color: var(--color-orange); font-size: 0.6rem; display: block; margin-bottom: 2px;">${noticia.categoria_nombre || noticia.categoria_name}</span>
          <h3 class="post-card-carousel-infinite-title">${noticia.titulo}</h3>
        </div>
        <div class="post-card-carousel-infinite-meta">
          <span>${fecha}</span>
        </div>
      </div>
    `;
    card.addEventListener('click', () => { window.location.hash = '#/noticia/' + noticia.id; });
    return card;
  }

  function initInfiniteCarousels() {
    const carousels = document.querySelectorAll('.posts-carousel-infinite-wrapper');
    carousels.forEach(wrapper => {
      const track = wrapper.querySelector('.posts-carousel-infinite-track');
      const cards = track.querySelectorAll('.post-card-carousel-infinite');
      if (cards.length <= 1) return;
      
      let currentIndex = 0;
      let intervalId = null;
      
      function getVisibleCount() {
        return window.innerWidth <= 768 ? 1 : 3;
      }
      
      function slide() {
        const visibleCount = getVisibleCount();
        const totalCount = cards.length;
        const maxIndex = Math.max(0, totalCount - visibleCount);
        
        currentIndex++;
        if (currentIndex > maxIndex) {
          currentIndex = 0;
        }
        
        const card = cards[0];
        const cardWidth = card.getBoundingClientRect().width;
        const computedGap = parseFloat(window.getComputedStyle(track).gap);
        const gap = Number.isFinite(computedGap) ? computedGap : (window.innerWidth <= 768 ? 16 : 24);
        const offset = currentIndex * (cardWidth + gap);
        
        track.style.transform = `translateX(-${offset}px)`;
      }
      
      function start() {
        stop();
        intervalId = setInterval(slide, 3000);
      }
      
      function stop() {
        if (intervalId) {
          clearInterval(intervalId);
          intervalId = null;
        }
      }
      
      start();
      
      wrapper.addEventListener('mouseenter', stop);
      wrapper.addEventListener('mouseleave', start);
      
      window.addEventListener('resize', () => {
        currentIndex = 0;
        track.style.transform = 'translateX(0)';
      });
    });
  }

  // ==========================================
  // WIDGETS Y HELPERS ADICIONALES (4 COLUMNAS)
  // ==========================================

  // Crear bloque de anuncio para la grilla izquierda
  function crearAdBlockGrid(espacioColumnas) {
    let ad = null;
    let claseSpan = `ad-block-span-${espacioColumnas}`;
    
    if (espacioColumnas === 1) {
      adsGeneradosGridCount++;
      const posEspecifica = `P${adsGeneradosGridCount}`; // P1, P2
      ad = obtenerPublicidadParaPosicion(posEspecifica) || obtenerPublicidadParaPosicion('banner_300x300');
    } else if (espacioColumnas === 2) {
      ad = obtenerPublicidadParaPosicion('P-Middle-Fino') || obtenerPublicidadParaPosicion('P-Middle') || obtenerPublicidadParaPosicion('banner_700x100') || obtenerPublicidadParaPosicion('banner_700x200');
    } else {
      ad = obtenerPublicidadParaPosicion('P-Middle') || obtenerPublicidadParaPosicion('P-Middle-Fino') || obtenerPublicidadParaPosicion('banner_700x200') || obtenerPublicidadParaPosicion('banner_700x100');
    }

    if (!ad) return null;

    const div = document.createElement('div');
    div.className = `ad-block-container ${claseSpan}`;
    div.innerHTML = createAdMarkup(ad);
    return div;
  }

  // Clima Semanal a 5 días
  async function renderClimaSemanal() {
    const container = document.getElementById('weather-weekly-container');
    if (!container) return;
    
    try {
      const res = await fetch('https://api.open-meteo.com/v1/forecast?latitude=-38.8789&longitude=-71.1803&daily=temperature_2m_max,temperature_2m_min,weathercode&timezone=America/Argentina/Salta');
      if (!res.ok) throw new Error();
      const data = await res.json();
      
      if (data && data.daily) {
        container.innerHTML = '';
        const weatherGrid = document.createElement('div');
        weatherGrid.className = 'weather-weekly-container';
        
        const diasSemana = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
        
        for (let i = 0; i < 5; i++) {
          const date = new Date(data.daily.time[i] + 'T00:00:00');
          const dayName = diasSemana[date.getDay()];
          const maxTemp = Math.round(data.daily.temperature_2m_max[i]);
          const minTemp = Math.round(data.daily.temperature_2m_min[i]);
          const code = data.daily.weathercode[i];
          
          let iconClass = 'fa-sun';
          if ([1, 2, 3].includes(code)) iconClass = 'fa-cloud-sun';
          else if ([45, 48].includes(code)) iconClass = 'fa-smog';
          else if ([51, 53, 55, 61, 63, 65, 80, 81, 82].includes(code)) iconClass = 'fa-cloud-showers-heavy';
          else if ([71, 73, 75, 77, 85, 86].includes(code)) iconClass = 'fa-snowflake';
          else if ([95, 96, 99].includes(code)) iconClass = 'fa-cloud-bolt';
          
          const dayDiv = document.createElement('div');
          dayDiv.className = 'weather-weekly-day';
          dayDiv.innerHTML = `
            <span class="weather-weekly-day-name">${dayName}</span>
            <i class="fa-solid ${iconClass} weather-weekly-icon"></i>
            <span class="weather-weekly-temps">${maxTemp}°/${minTemp}°</span>
          `;
          weatherGrid.appendChild(dayDiv);
        }
        container.appendChild(weatherGrid);
      }
    } catch (err) {
      console.error('Error al cargar clima semanal, cargando fallback...', err);
      renderClimaSemanalFallback(container);
    }
  }

  function renderClimaSemanalFallback(container) {
    container.innerHTML = `
      <div class="weather-weekly-container">
        <div class="weather-weekly-day">
          <span class="weather-weekly-day-name">Lun</span>
          <i class="fa-solid fa-cloud-sun weather-weekly-icon"></i>
          <span class="weather-weekly-temps">8°/2°</span>
        </div>
        <div class="weather-weekly-day">
          <span class="weather-weekly-day-name">Mar</span>
          <i class="fa-solid fa-snowflake weather-weekly-icon"></i>
          <span class="weather-weekly-temps">4°/-1°</span>
        </div>
        <div class="weather-weekly-day">
          <span class="weather-weekly-day-name">Mié</span>
          <i class="fa-solid fa-cloud-showers-heavy weather-weekly-icon"></i>
          <span class="weather-weekly-temps">6°/1°</span>
        </div>
        <div class="weather-weekly-day">
          <span class="weather-weekly-day-name">Jue</span>
          <i class="fa-solid fa-sun weather-weekly-icon"></i>
          <span class="weather-weekly-temps">9°/1°</span>
        </div>
        <div class="weather-weekly-day">
          <span class="weather-weekly-day-name">Vie</span>
          <i class="fa-solid fa-sun weather-weekly-icon"></i>
          <span class="weather-weekly-temps">11°/3°</span>
        </div>
      </div>
    `;
  }

  // Fixture Mundial
  function renderFixtureMundial() {
    const container = document.getElementById('fixture-container');
    if (!container) return;
    
    const partidos = [
      {
        equipoA: 'Argentina', flagA: 'ar', scoreA: 2,
        equipoB: 'Francia', flagB: 'fr', scoreB: 1,
        estado: 'Finalizado', fecha: 'Ayer'
      },
      {
        equipoA: 'Brasil', flagA: 'br', scoreA: 1,
        equipoB: 'Alemania', flagB: 'de', scoreB: 1,
        estado: 'En vivo', fecha: '72\''
      },
      {
        equipoA: 'España', flagA: 'es', scoreA: '-',
        equipoB: 'Italia', flagB: 'it', scoreB: '-',
        estado: 'Próximo', fecha: 'Hoy 20:00'
      }
    ];
    
    container.innerHTML = '';
    partidos.forEach(p => {
      const row = document.createElement('div');
      row.className = 'fixture-match-row';
      
      const scoreText = p.scoreA === '-' ? 'vs' : `${p.scoreA} - ${p.scoreB}`;
      const isLive = p.estado === 'En vivo';
      
      row.innerHTML = `
        <div class="fixture-team team-a">
          <span class="fixture-team-name">${p.equipoA}</span>
          <img src="https://flagcdn.com/w20/${p.flagA}.png" alt="${p.equipoA}" class="fixture-flag" loading="lazy" decoding="async">
        </div>
        <div class="fixture-info">
          <span class="fixture-score" style="${isLive ? 'color: var(--color-orange);' : ''}">${scoreText}</span>
          <span class="fixture-date" style="${isLive ? 'color: var(--color-orange); font-weight:700;' : ''}">${isLive ? 'EN VIVO' : p.fecha}</span>
        </div>
        <div class="fixture-team team-b">
          <img src="https://flagcdn.com/w20/${p.flagB}.png" alt="${p.equipoB}" class="fixture-flag" loading="lazy" decoding="async">
          <span class="fixture-team-name">${p.equipoB}</span>
        </div>
      `;
      container.appendChild(row);
    });
  }

  function renderSidebarCategoriesFromData(sidebarResults) {
    const placeholders = ['sidebar-policiales-category', 'sidebar-curiosidades-category', 'sidebar-compact-category'];
    placeholders.forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.style.display = 'none';
        el.innerHTML = '';
      }
    });

    document.querySelectorAll('[id^="sidebar-dynamic-cat-"]').forEach(el => el.remove());

    const iconMap = {
      'policiales': 'fa-solid fa-building-shield',
      'entretenimiento-y-curiosidades': 'fa-solid fa-lightbulb',
      'mascotas': 'fa-solid fa-paw',
      'deportes': 'fa-solid fa-volleyball',
      'economia': 'fa-solid fa-wallet',
      'politica': 'fa-solid fa-landmark',
      'tecnologia': 'fa-solid fa-laptop-code',
      'guias-de-servicios-y-reservas': 'fa-solid fa-concierge-bell',
      'provinciales': 'fa-solid fa-map-location-dot',
      'nacionales': 'fa-solid fa-flag',
      'internacionales': 'fa-solid fa-globe'
    };

    let lastContainer = document.getElementById(placeholders[placeholders.length - 1]);
    let slotIdx = 0;

    for (let i = 0; i < (sidebarResults || []).length; i++) {
      const { cat, noticias } = sidebarResults[i];
      const conPortada = (noticias || []).filter(n => n && n.imagen_url);
      if (conPortada.length === 0) continue;

      let container;
      if (slotIdx < placeholders.length) {
        container = document.getElementById(placeholders[slotIdx]);
      } else {
        container = document.createElement('div');
        container.className = 'sidebar-widget compact-category-widget';
        container.id = `sidebar-dynamic-cat-${cat.id}`;
        if (lastContainer && lastContainer.parentNode) {
          lastContainer.parentNode.insertBefore(container, lastContainer.nextSibling);
          lastContainer = container;
        }
      }
      slotIdx++;

      if (container) {
        const iconClass = iconMap[cat.slug] || 'fa-solid fa-newspaper';
        populateSidebarContainerWithData(cat, container, iconClass, conPortada);
      }
    }
  }

  // Widget de Categorías Dinámicas en Barra Lateral (Consultas en Paralelo - respaldo)
  async function renderSidebarCategoriesDynamically() {
    try {
      const catRes = await fetch('/api/categorias');
      const categorias = await catRes.json();

      const rightCats = categorias.filter(c => c.posicion_home === 'derecha');
      rightCats.sort((a, b) => (a.orden || 0) - (b.orden || 0) || a.id - b.id);

      if (rightCats.length === 0) return;

      const sidebarNewsPromises = rightCats.map(async (cat) => {
        const limit = cat.limite_home || 3;
        try {
          const res = await fetch(`/api/noticias?categoria=${cat.slug}&limite=${limit}`);
          const noticias = await res.json();
          return { cat, noticias };
        } catch (e) {
          return { cat, noticias: [] };
        }
      });

      const sidebarResults = await Promise.all(sidebarNewsPromises);
      renderSidebarCategoriesFromData(sidebarResults);
    } catch (err) {
      console.error('Error rendering sidebar categories dynamically:', err);
    }
  }

  function populateSidebarContainerWithData(category, container, iconClass, noticias) {
    const conPortada = (noticias || []).filter(n => n && n.imagen_url);
    if (conPortada.length === 0) {
      container.style.display = 'none';
      return;
    }
    
    container.style.display = 'block';
    
    const diseno = category.diseno_home || 'list';
    let listClass = 'compact-posts-list';
    if (diseno === 'large-image') {
      listClass = 'posts-large-image-layout';
    } else if (diseno === 'title-overlay') {
      listClass = 'posts-title-overlay-layout';
    }

    container.innerHTML = `
      <h3 class="widget-title"><i class="${iconClass || 'fa-solid fa-list-ul'}"></i> ${category.nombre}</h3>
      <div class="${listClass}"></div>
    `;
    
    const listContainer = container.querySelector(`.${listClass}`);
    
    conPortada.forEach(n => {
      let item;
      if (diseno === 'large-image') {
        item = createPostLargeImageMarkup(n);
      } else if (diseno === 'title-overlay') {
        item = createPostTitleOverlayMarkup(n);
      } else {
        item = document.createElement('div');
        item.className = 'compact-post-item';
        
        const rawImg = n.imagen_url;
        const imagen = getOptimizedImageUrl(rawImg, 480);
        const rawFallback = sanitizeTextForAttr(extractRawImageUrl(rawImg));
        const fecha = new Date(n.fecha).toLocaleDateString('es-AR');
        
        item.innerHTML = `
          <div class="compact-post-thumb">
            <img src="${imagen}" data-raw-src="${rawFallback}" alt="${sanitizeTextForAttr(n.titulo)}" loading="lazy" decoding="async">
          </div>
          <div class="compact-post-content">
            <h4 class="compact-post-title">${n.titulo}</h4>
            <span class="compact-post-meta">${fecha}</span>
          </div>
        `;
        item.addEventListener('click', () => {
          window.location.hash = '#/noticia/' + n.id;
        });
      }
      listContainer.appendChild(item);
    });
  }

  // Ejecutar al cargar la app
  init();
});
