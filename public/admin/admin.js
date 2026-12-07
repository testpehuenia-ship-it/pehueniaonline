// Lógica del Panel de Administración Principal - Pehuenia Online

document.addEventListener('DOMContentLoaded', () => {
  // Interceptor de autenticación para todas las llamadas /api/admin/*
  const ADMIN_TOKEN_KEY = 'ph_admin_token';
  const nativeFetch = window.fetch.bind(window);
  let loginResolvers = [];

  function mostrarLoginAdminOverlay(msgError = '') {
    const overlay = document.getElementById('admin-login-overlay');
    const errEl = document.getElementById('admin-login-error');
    const passInput = document.getElementById('admin-login-password');
    if (overlay) {
      overlay.style.display = 'flex';
    }
    if (errEl) {
      if (msgError) {
        errEl.textContent = msgError;
        errEl.style.display = 'block';
      } else {
        errEl.style.display = 'none';
      }
    }
    if (passInput) {
      passInput.value = '';
      setTimeout(() => passInput.focus(), 50);
    }
  }

  window.fetch = async function(input, initOpts = {}) {
    const urlStr = typeof input === 'string' ? input : (input && input.url) || '';
    if (urlStr.startsWith('/api/admin')) {
      const opts = { ...initOpts, credentials: 'same-origin' };
      const headers = new Headers(opts.headers || {});
      const savedToken = sessionStorage.getItem(ADMIN_TOKEN_KEY);
      if (savedToken && !headers.has('X-Admin-Token')) {
        headers.set('X-Admin-Token', savedToken);
      }
      opts.headers = headers;
      const response = await nativeFetch(input, opts);
      if (response.status === 401 && !urlStr.startsWith('/api/admin/login') && !urlStr.startsWith('/api/admin/cambiar-password')) {
        sessionStorage.removeItem(ADMIN_TOKEN_KEY);
        mostrarLoginAdminOverlay('Tu sesión expiró o requiere autenticación. Ingresá tu contraseña.');
      }
      return response;
    }
    return nativeFetch(input, initOpts);
  };

  async function asegurarAutenticacionAdmin() {
    try {
      const res = await nativeFetch('/api/admin/auth-status?_t=' + Date.now(), {
        credentials: 'same-origin',
        headers: sessionStorage.getItem(ADMIN_TOKEN_KEY)
          ? { 'X-Admin-Token': sessionStorage.getItem(ADMIN_TOKEN_KEY) }
          : {}
      });
      if (res.ok) {
        const data = await res.json();
        if (data && data.authenticated) {
          return true;
        }
      }
    } catch (e) {
      // Continuar con pantalla de bloqueo
    }
    mostrarLoginAdminOverlay();
    return new Promise((resolve) => {
      loginResolvers.push(resolve);
    });
  }

  // Estado
  let categorias = [];
  let appConfigs = {};
  let todasLasNoticias = [];
  let noticiasFiltros = {
    categoria: '',
    estado: '',
    fecha: ''
  };
  let noticiasOrden = {
    columna: 'fecha',
    direccion: 'desc'
  };

  // Elementos
  const el = {
    statHoy: document.getElementById('stat-hoy'),
    statBorradores: document.getElementById('stat-borradores'),
    statVisitas: document.getElementById('stat-visitas'),
    
    analyticsDot: document.getElementById('analytics-status-dot'),
    analyticsText: document.getElementById('analytics-status-text'),
    analyticsDisplay: document.getElementById('analytics-id-display'),
    
    noticiasTableBody: document.getElementById('noticias-table-body'),
    
    btnNuevaNoticia: document.getElementById('btn-nueva-noticia'),
    btnNuevaNoticiaQuick: document.getElementById('btn-nueva-noticia-quick'),
    btnGuardarNoticia: document.getElementById('btn-guardar-noticia'),
    
    btnConfigAnalytics: document.getElementById('btn-config-analytics'),
    btnGuardarConfig: document.getElementById('btn-guardar-configuraciones'),
    
    // Inputs Form Noticias
    formNoticia: document.getElementById('form-noticia'),
    noticiaId: document.getElementById('noticia-id'),
    noticiaTitulo: document.getElementById('noticia-titulo'),
    noticiaCopete: document.getElementById('noticia-copete'),
    noticiaCategoria: document.getElementById('noticia-categoria'),
    noticiaImagen: document.getElementById('noticia-imagen'),
    noticiaArchivos: document.getElementById('noticia-archivos'),
    previsualizacionImagenes: document.getElementById('previsualizacion-imagenes'),
    noticiaAutor: document.getElementById('noticia-autor'),
    noticiaContenido: document.getElementById('noticia-contenido'),
    noticiaEstado: document.getElementById('noticia-estado'),
    
    // Inputs Form Config
    formConfig: document.getElementById('form-configuraciones'),
    configGeminiKey: document.getElementById('config-gemini-key'),
    configGroqKey: document.getElementById('config-groq-key'),
    configAnalyticsId: document.getElementById('config-analytics-id'),
    configNombreDiario: document.getElementById('config-nombre-diario'),
    configClimaCiudad: document.getElementById('config-clima-ciudad'),
    configCloudinaryName: document.getElementById('config-cloudinary-cloud-name'),
    configCloudinaryPreset: document.getElementById('config-cloudinary-upload-preset'),
    
    // Tabs de Navegación
    tabInicio: document.getElementById('menu-inicio'),
    tabNoticias: document.getElementById('menu-noticias'),
    tabPublicidad: document.getElementById('menu-publicidad'),
    tabCategorias: document.getElementById('menu-categorias'),
    tabTelegram: document.getElementById('menu-telegram'),
    tabConfig: document.getElementById('menu-config'),
    
    sections: {
      inicio: document.getElementById('section-inicio'),
      noticias: document.getElementById('section-noticias'),
      publicidad: document.getElementById('section-publicidad'),
      categorias: document.getElementById('section-categorias'),
      telegram: document.getElementById('section-telegram')
    },

    // Sección Telegram Video News
    tgChannelInput: document.getElementById('tg-channel-input'),
    tgBotToken: document.getElementById('tg-bot-token'),
    btnTgToggleToken: document.getElementById('btn-tg-toggle-token'),
    tgQuickChannels: document.getElementById('tg-quick-channels'),
    tgCategoria: document.getElementById('tg-categoria'),
    tgCoverStyle: document.getElementById('tg-cover-style'),
    tgCoverPlay: document.getElementById('tg-cover-play'),
    tgTone: document.getElementById('tg-tone'),
    tgEstado: document.getElementById('tg-estado'),
    tgLimit: document.getElementById('tg-limit'),
    tgAiEnabled: document.getElementById('tg-ai-enabled'),
    btnTgPreview: document.getElementById('btn-tg-preview'),
    btnTgImportarLote: document.getElementById('btn-tg-importar-lote'),
    btnNuevaCampanaTg: document.getElementById('btn-nueva-campana-tg'),
    modalCampanaTgTitle: document.getElementById('modal-campana-tg-title'),
    formCampanaTg: document.getElementById('form-campana-tg'),
    tgCampanaId: document.getElementById('tg-campana-id'),
    tgCampanaNombre: document.getElementById('tg-campana-nombre'),
    tgCampanaFeed: document.getElementById('tg-campana-feed'),
    tgModalQuickChannels: document.getElementById('tg-modal-quick-channels'),
    tgCampanaCategoria: document.getElementById('tg-campana-categoria'),
    tgCampanaLimite: document.getElementById('tg-campana-limite'),
    tgCampanaFrecuencia: document.getElementById('tg-campana-frecuencia'),
    tgCampanaEstado: document.getElementById('tg-campana-estado'),
    tgCampanaAutoReformular: document.getElementById('tg-campana-auto-reformular'),
    tgCampanaAutoPublicar: document.getElementById('tg-campana-auto-publicar'),
    tgStatusBanner: document.getElementById('tg-status-banner'),
    tgPreviewStage: document.getElementById('tg-preview-stage'),
    tgChannelSummary: document.getElementById('tg-channel-summary'),
    tgRejectedSummary: document.getElementById('tg-rejected-summary'),
    tgVideoSelector: document.getElementById('tg-video-selector'),
    tgPreviewCover: document.getElementById('tg-preview-cover'),
    tgPreviewVideo: document.getElementById('tg-preview-video'),
    tgEditTitle: document.getElementById('tg-edit-title'),
    tgEditLead: document.getElementById('tg-edit-lead'),
    tgEditBody: document.getElementById('tg-edit-body'),
    tgPreviewHashtags: document.getElementById('tg-preview-hashtags'),
    btnTgPublicar: document.getElementById('btn-tg-publicar'),
    tgCampanasTableBody: document.getElementById('tg-campanas-table-body'),

    // Publicidad elements
    pubTableBody: document.getElementById('publicidad-table-body'),
    btnNuevaPublicidad: document.getElementById('btn-nueva-publicidad'),
    btnGuardarPublicidad: document.getElementById('btn-guardar-publicidad'),
    formPublicidad: document.getElementById('form-publicidad'),
    pubId: document.getElementById('pub-id'),
    pubNombre: document.getElementById('pub-nombre'),
    pubTipo: document.getElementById('pub-tipo'),
    pubFormato: document.getElementById('pub-formato'),
    pubArchivoInput: document.getElementById('pub-archivo-input'),
    pubUrlArchivo: document.getElementById('pub-url-archivo'),
    pubUrlDestino: document.getElementById('pub-url-destino'),
    pubActivo: document.getElementById('pub-activo'),
    previsualizacionPub: document.getElementById('previsualizacion-pub'),

    // Categorías Config elements
    categoriasIzquierdaTableBody: document.getElementById('categorias-izquierda-table-body'),
    categoriasDerechaTableBody: document.getElementById('categorias-derecha-table-body'),
    btnGuardarCategoriaConfig: document.getElementById('btn-guardar-categoria-config'),
    formCategoriaConfig: document.getElementById('form-categoria-config'),
    catConfigId: document.getElementById('cat-config-id'),
    catConfigNombre: document.getElementById('cat-config-nombre'),
    catConfigDiseno: document.getElementById('cat-config-diseno'),
    catConfigLimite: document.getElementById('cat-config-limite'),
    catConfigPosicion: document.getElementById('cat-config-posicion'),
    catConfigOrden: document.getElementById('cat-config-orden'),

    // Filtros de Noticias elements
    filtroNoticiaCategoria: document.getElementById('filtro-noticia-categoria'),
    filtroNoticiaEstado: document.getElementById('filtro-noticia-estado'),
    filtroNoticiaFecha: document.getElementById('filtro-noticia-fecha'),
    btnLimpiarFiltros: document.getElementById('btn-limpiar-filtros'),
    headerNoticiaCategoria: document.getElementById('header-noticia-categoria'),
    headerNoticiaFecha: document.getElementById('header-noticia-fecha')
  };

  // ==========================================
  // INICIALIZACIÓN
  // ==========================================

  async function init() {
    setupAuthListeners();
    await asegurarAutenticacionAdmin();
    setupEventListeners();
    await fetchCategorias();
    
    // Manejar tab activa por URL query
    const urlParams = new URLSearchParams(window.location.search);
    const tabParam = urlParams.get('tab');
    
    if (tabParam === 'noticias') {
      switchTab('noticias');
    } else if (tabParam === 'publicidad') {
      switchTab('publicidad');
    } else if (tabParam === 'categorias') {
      switchTab('categorias');
    } else if (tabParam === 'telegram') {
      switchTab('telegram');
    } else if (tabParam === 'config') {
      switchTab('inicio');
      abrirModal('modal-configuraciones');
    } else {
      switchTab('inicio');
    }
  }

  // ==========================================
  // NAVEGACIÓN Y TABS
  // ==========================================

  function setupEventListeners() {
    el.tabInicio.addEventListener('click', (e) => {
      e.preventDefault();
      switchTab('inicio');
    });
    el.tabNoticias.addEventListener('click', (e) => {
      e.preventDefault();
      switchTab('noticias');
    });
    el.tabPublicidad.addEventListener('click', (e) => {
      e.preventDefault();
      switchTab('publicidad');
    });
    el.tabCategorias.addEventListener('click', (e) => {
      e.preventDefault();
      switchTab('categorias');
    });
    if (el.tabTelegram) {
      el.tabTelegram.addEventListener('click', (e) => {
        e.preventDefault();
        switchTab('telegram');
      });
    }
    el.tabConfig.addEventListener('click', (e) => {
      e.preventDefault();
      abrirModal('modal-configuraciones');
    });

    el.btnConfigAnalytics.addEventListener('click', () => {
      abrirModal('modal-configuraciones');
      el.configAnalyticsId.focus();
    });

    // Modales de noticias
    el.btnNuevaNoticia.addEventListener('click', () => abrirModalNoticia());
    el.btnNuevaNoticiaQuick.addEventListener('click', () => abrirModalNoticia());
    el.formNoticia.addEventListener('submit', guardarNoticia);
    el.formConfig.addEventListener('submit', guardarConfiguraciones);
    el.noticiaArchivos.addEventListener('change', manejarSubidaImagenes);

    // Publicidad
    el.btnNuevaPublicidad.addEventListener('click', () => abrirModalPublicidad());
    el.formPublicidad.addEventListener('submit', guardarPublicidad);
    el.pubArchivoInput.addEventListener('change', manejarSubidaPublicidad);
    el.pubUrlArchivo.addEventListener('input', () => {
      actualizarPrevisualizacionPub(el.pubUrlArchivo.value, el.pubFormato.value);
    });
    el.pubFormato.addEventListener('change', () => {
      actualizarPrevisualizacionPub(el.pubUrlArchivo.value, el.pubFormato.value);
    });

    // Categorías Config
    el.formCategoriaConfig.addEventListener('submit', guardarCategoriaConfig);

    // Eventos de Filtrado de Noticias
    if (el.filtroNoticiaCategoria) {
      el.filtroNoticiaCategoria.addEventListener('change', (e) => {
        noticiasFiltros.categoria = e.target.value;
        renderNoticiasFiltradasYOrdenadas();
      });
    }
    if (el.filtroNoticiaEstado) {
      el.filtroNoticiaEstado.addEventListener('change', (e) => {
        noticiasFiltros.estado = e.target.value;
        renderNoticiasFiltradasYOrdenadas();
      });
    }
    if (el.filtroNoticiaFecha) {
      el.filtroNoticiaFecha.addEventListener('input', (e) => {
        noticiasFiltros.fecha = e.target.value;
        renderNoticiasFiltradasYOrdenadas();
      });
    }
    if (el.btnLimpiarFiltros) {
      el.btnLimpiarFiltros.addEventListener('click', () => {
        if (el.filtroNoticiaCategoria) el.filtroNoticiaCategoria.value = '';
        if (el.filtroNoticiaEstado) el.filtroNoticiaEstado.value = '';
        if (el.filtroNoticiaFecha) el.filtroNoticiaFecha.value = '';
        noticiasFiltros.categoria = '';
        noticiasFiltros.estado = '';
        noticiasFiltros.fecha = '';
        renderNoticiasFiltradasYOrdenadas();
      });
    }

    // Eventos de Ordenación de Noticias
    if (el.headerNoticiaCategoria) {
      el.headerNoticiaCategoria.addEventListener('click', () => {
        if (noticiasOrden.columna === 'categoria') {
          noticiasOrden.direccion = noticiasOrden.direccion === 'asc' ? 'desc' : 'asc';
        } else {
          noticiasOrden.columna = 'categoria';
          noticiasOrden.direccion = 'asc';
        }
        actualizarIconosOrdenNoticias();
        renderNoticiasFiltradasYOrdenadas();
      });
    }
    if (el.headerNoticiaFecha) {
      el.headerNoticiaFecha.addEventListener('click', () => {
        if (noticiasOrden.columna === 'fecha') {
          noticiasOrden.direccion = noticiasOrden.direccion === 'asc' ? 'desc' : 'asc';
        } else {
          noticiasOrden.columna = 'fecha';
          noticiasOrden.direccion = 'desc';
        }
        actualizarIconosOrdenNoticias();
        renderNoticiasFiltradasYOrdenadas();
      });
    }
  }

  function switchTab(tabName) {
    // Clases del menú
    el.tabInicio.classList.remove('active');
    el.tabNoticias.classList.remove('active');
    el.tabPublicidad.classList.remove('active');
    el.tabCategorias.classList.remove('active');
    if (el.tabTelegram) el.tabTelegram.classList.remove('active');
    
    // Ocultar todas las secciones
    Object.keys(el.sections).forEach(key => {
      if (el.sections[key]) el.sections[key].style.display = 'none';
    });

    if (tabName === 'inicio') {
      el.tabInicio.classList.add('active');
      el.sections.inicio.style.display = 'block';
      document.getElementById('page-title').textContent = 'Panel de Control';
      fetchDashboardStats();
    } else if (tabName === 'noticias') {
      el.tabNoticias.classList.add('active');
      el.sections.noticias.style.display = 'block';
      document.getElementById('page-title').textContent = 'Gestión de Noticias';
      fetchNoticiasList();
    } else if (tabName === 'publicidad') {
      el.tabPublicidad.classList.add('active');
      el.sections.publicidad.style.display = 'block';
      document.getElementById('page-title').textContent = 'Gestión de Anuncios Publicitarios';
      fetchPublicidadesList();
    } else if (tabName === 'categorias') {
      el.tabCategorias.classList.add('active');
      el.sections.categorias.style.display = 'block';
      document.getElementById('page-title').textContent = 'Diseño de Portada por Categoría';
      fetchCategoriasConfigList();
    } else if (tabName === 'telegram') {
      if (el.tabTelegram) el.tabTelegram.classList.add('active');
      if (el.sections.telegram) el.sections.telegram.style.display = 'block';
      document.getElementById('page-title').textContent = 'Telegram Videos (Entretenimiento y Curiosidades)';
      initTelegramSection();
    }
  }

  // ==========================================
  // CARGA DE CONFIGURACIÓN Y ESTADÍSTICAS
  // ==========================================

  async function fetchDashboardStats() {
    try {
      const res = await fetch('/api/admin/estadisticas?_t=' + Date.now());
      const stats = await res.json();
      
      el.statHoy.textContent = stats.noticiasHoy;
      el.statBorradores.textContent = stats.borradores;
      el.statVisitas.textContent = stats.lecturasTotales.toLocaleString('es-AR');
    } catch (e) {
      console.error('Error al cargar estadísticas');
    }

    // Config de Analytics
    try {
      const res = await fetch('/api/admin/configuraciones?_t=' + Date.now());
      const configs = await res.json();
      
      el.configGeminiKey.value = configs.gemini_api_key || '';
      if (el.configGroqKey) el.configGroqKey.value = configs.groq_api_key || '';
      el.configAnalyticsId.value = configs.analytics_id || '';
      el.configNombreDiario.value = configs.nombre_diario || 'PEHUENIA ONLINE';
      el.configClimaCiudad.value = configs.clima_ciudad || 'Villa Pehuenia';
      
      appConfigs = configs;
      el.configCloudinaryName.value = configs.cloudinary_cloud_name || '';
      el.configCloudinaryPreset.value = configs.cloudinary_upload_preset || '';

      if (configs.analytics_id) {
        el.analyticsDot.className = 'status-dot connected';
        el.analyticsText.textContent = 'Conectado';
        el.analyticsDisplay.textContent = `Google Analytics activo (ID: ${configs.analytics_id})`;
      } else {
        el.analyticsDot.className = 'status-dot';
        el.analyticsText.textContent = 'Sin conectar';
        el.analyticsDisplay.textContent = 'Agrega tu ID de Analytics para ver estadísticas reales';
      }
    } catch (e) {
      console.error('Error al cargar configuraciones');
    }
  }

  async function fetchCategorias() {
    try {
      const res = await fetch('/api/categorias?_t=' + Date.now());
      categorias = await res.json();
      
      el.noticiaCategoria.innerHTML = '';
      categorias.forEach(cat => {
        const option = document.createElement('option');
        option.value = cat.id;
        option.textContent = cat.nombre;
        el.noticiaCategoria.appendChild(option);
      });

      if (el.filtroNoticiaCategoria) {
        el.filtroNoticiaCategoria.innerHTML = '<option value="">Todas las Categorías</option>';
        categorias.forEach(cat => {
          const option = document.createElement('option');
          option.value = cat.id;
          option.textContent = cat.nombre;
          el.filtroNoticiaCategoria.appendChild(option);
        });
      }

      if (el.tgCategoria) {
        el.tgCategoria.innerHTML = '';
        let defaultTgCatId = null;
        categorias.forEach(cat => {
          const option = document.createElement('option');
          option.value = cat.id;
          option.textContent = cat.nombre;
          el.tgCategoria.appendChild(option);
          const slug = (cat.slug || '').toLowerCase();
          const nombre = (cat.nombre || '').toLowerCase();
          if (!defaultTgCatId && (slug === 'entretenimiento-y-curiosidades' || nombre.includes('entretenimiento') || nombre.includes('curiosidades'))) {
            defaultTgCatId = String(cat.id);
          }
        });
        if (defaultTgCatId) {
          el.tgCategoria.value = defaultTgCatId;
        }
      }

      if (el.tgCampanaCategoria) {
        el.tgCampanaCategoria.innerHTML = '';
        let defaultModalCatId = null;
        categorias.forEach(cat => {
          const option = document.createElement('option');
          option.value = cat.id;
          option.textContent = cat.nombre;
          el.tgCampanaCategoria.appendChild(option);
          const slug = (cat.slug || '').toLowerCase();
          const nombre = (cat.nombre || '').toLowerCase();
          if (!defaultModalCatId && (slug === 'entretenimiento-y-curiosidades' || nombre.includes('entretenimiento') || nombre.includes('curiosidades'))) {
            defaultModalCatId = String(cat.id);
          }
        });
        if (defaultModalCatId) {
          el.tgCampanaCategoria.value = defaultModalCatId;
        }
      }
    } catch (e) {
      console.error('Error al cargar categorías');
    }
  }

  // Guardar configuración general
  async function guardarConfiguraciones(e) {
    e.preventDefault();
    const payload = {
      gemini_api_key: el.configGeminiKey.value.trim(),
      groq_api_key: el.configGroqKey ? el.configGroqKey.value.trim() : '',
      analytics_id: el.configAnalyticsId.value.trim(),
      nombre_diario: el.configNombreDiario.value.trim(),
      clima_ciudad: el.configClimaCiudad.value.trim(),
      cloudinary_cloud_name: el.configCloudinaryName.value.trim(),
      cloudinary_upload_preset: el.configCloudinaryPreset.value.trim()
    };

    try {
      const res = await fetch('/api/admin/configuraciones', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      
      if (res.ok) {
        appConfigs = payload;
        alert('Configuraciones guardadas correctamente.');
        cerrarModal('modal-configuraciones');
        fetchDashboardStats();
      } else {
        alert('Error al guardar las configuraciones.');
      }
    } catch (err) {
      console.error(err);
      alert('Error en el servidor.');
    }
  }

  // ==========================================
  // GESTIÓN DE NOTICIAS (CRUD)
  // ==========================================

  async function fetchNoticiasList() {
    try {
      const res = await fetch('/api/admin/noticias?_t=' + Date.now());
      todasLasNoticias = await res.json();
      renderNoticiasFiltradasYOrdenadas();
    } catch (e) {
      el.noticiasTableBody.innerHTML = '<tr><td colspan="6" style="text-align:center; color:var(--color-danger)">Error al cargar noticias.</td></tr>';
    }
  }

  function actualizarIconosOrdenNoticias() {
    const iconCat = el.headerNoticiaCategoria.querySelector('i');
    const iconFecha = el.headerNoticiaFecha.querySelector('i');
    
    iconCat.className = 'fa-solid fa-sort';
    iconFecha.className = 'fa-solid fa-sort';
    
    if (noticiasOrden.columna === 'categoria') {
      if (noticiasOrden.direccion === 'asc') {
        iconCat.className = 'fa-solid fa-sort-up';
      } else {
        iconCat.className = 'fa-solid fa-sort-down';
      }
    } else if (noticiasOrden.columna === 'fecha') {
      if (noticiasOrden.direccion === 'asc') {
        iconFecha.className = 'fa-solid fa-sort-up';
      } else {
        iconFecha.className = 'fa-solid fa-sort-down';
      }
    }
  }

  function renderNoticiasFiltradasYOrdenadas() {
    let filtradas = [...todasLasNoticias];
    
    // Filtrar por categoría
    if (noticiasFiltros.categoria) {
      filtradas = filtradas.filter(n => String(n.categoria_id) === String(noticiasFiltros.categoria));
    }
    
    // Filtrar por estado
    if (noticiasFiltros.estado) {
      filtradas = filtradas.filter(n => n.estado === noticiasFiltros.estado);
    }
    
    // Filtrar por fecha (YYYY-MM-DD)
    if (noticiasFiltros.fecha) {
      const filtroFechaStr = noticiasFiltros.fecha;
      filtradas = filtradas.filter(n => {
        if (!n.fecha) return false;
        return n.fecha.substring(0, 10) === filtroFechaStr;
      });
    }
    
    // Ordenar
    filtradas.sort((a, b) => {
      let valorA, valorB;
      
      if (noticiasOrden.columna === 'categoria') {
        valorA = (a.categoria_nombre || '').toLowerCase();
        valorB = (b.categoria_nombre || '').toLowerCase();
      } else {
        // Por defecto fecha
        valorA = a.fecha ? new Date(a.fecha).getTime() : 0;
        valorB = b.fecha ? new Date(b.fecha).getTime() : 0;
      }
      
      if (valorA < valorB) {
        return noticiasOrden.direccion === 'asc' ? -1 : 1;
      }
      if (valorA > valorB) {
        return noticiasOrden.direccion === 'asc' ? 1 : -1;
      }
      return 0;
    });
    
    // Renderizar
    el.noticiasTableBody.innerHTML = '';
    if (filtradas.length === 0) {
      el.noticiasTableBody.innerHTML = '<tr><td colspan="6" style="text-align:center">No se encontraron noticias que coincidan con los filtros.</td></tr>';
      return;
    }
    
    filtradas.forEach(n => {
      const tr = document.createElement('tr');
      const fecha = new Date(n.fecha).toLocaleDateString('es-AR', { hour: '2-digit', minute: '2-digit' });
      
      const badgeClass = n.estado === 'publicado' ? 'badge-published' : 'badge-draft';
      const badgeLabel = n.estado === 'publicado' ? 'Publicado' : 'Borrador';

      tr.innerHTML = `
        <td style="font-weight:600">
          <a href="../#/noticia/${n.id}" target="_blank" style="color: var(--color-primary, #0f4c81); text-decoration: none; cursor: pointer;">
            ${n.titulo}
          </a>
        </td>
        <td>${n.categoria_nombre}</td>
        <td>${fecha}</td>
        <td><i class="fa-regular fa-eye"></i> ${n.visitas}</td>
        <td><span class="badge ${badgeClass}">${badgeLabel}</span></td>
        <td>
          <button class="btn btn-outline btn-editar" style="padding:4px 8px; font-size:0.75rem;"><i class="fa-regular fa-pen-to-square"></i></button>
          <button class="btn btn-danger btn-eliminar" style="padding:4px 8px; font-size:0.75rem;"><i class="fa-regular fa-trash-can"></i></button>
        </td>
      `;

      tr.querySelector('.btn-editar').addEventListener('click', () => abrirModalNoticia(n));
      tr.querySelector('.btn-eliminar').addEventListener('click', () => eliminarNoticia(n.id));

      el.noticiasTableBody.appendChild(tr);
    });
  }

  function abrirModalNoticia(noticia = null) {
    el.formNoticia.reset();
    
    if (noticia) {
      el.modalNoticiaTitle.textContent = 'Editar Noticia';
      el.noticiaId.value = noticia.id;
      el.noticiaTitulo.value = noticia.titulo;
      el.noticiaCopete.value = noticia.copete || '';
      el.noticiaCategoria.value = noticia.categoria_id;
      el.noticiaImagen.value = noticia.imagen_url || '';
      el.noticiaAutor.value = noticia.autor || 'Redacción Pehuenia Online';
      el.noticiaContenido.value = noticia.contenido;
      el.noticiaEstado.value = noticia.estado;
    } else {
      el.modalNoticiaTitle.textContent = 'Redactar Nueva Noticia';
      el.noticiaId.value = '';
      el.noticiaAutor.value = 'Redacción Pehuenia Online';
    }
    
    abrirModal('modal-noticia');
  }

  async function guardarNoticia(e) {
    e.preventDefault();
    
    const id = el.noticiaId.value;
    const payload = {
      titulo: el.noticiaTitulo.value.trim(),
      copete: el.noticiaCopete.value.trim(),
      categoria_id: parseInt(el.noticiaCategoria.value),
      imagen_url: el.noticiaImagen.value.trim(),
      autor: el.noticiaAutor.value.trim(),
      contenido: el.noticiaContenido.value.trim(),
      estado: el.noticiaEstado.value
    };

    if (!payload.titulo || !payload.contenido) {
      alert('Por favor completa el título y el desarrollo de la noticia.');
      return;
    }
    if (!payload.imagen_url) {
      alert('La noticia debe tener una imagen de portada válida. No se puede publicar sin portada.');
      return;
    }

    const method = id ? 'PUT' : 'POST';
    const endpoint = id ? `/api/admin/noticias/${id}` : '/api/admin/noticias';

    try {
      const res = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));

      if (res.ok) {
        alert(id ? 'Noticia modificada correctamente.' : 'Noticia creada correctamente.');
        cerrarModal('modal-noticia');
        fetchNoticiasList();
      } else {
        alert(data.error || 'Error al guardar la noticia.');
      }
    } catch (err) {
      console.error(err);
      alert('Error de red.');
    }
  }

  async function eliminarNoticia(id) {
    if (!confirm('¿Seguro que deseas eliminar esta noticia permanentemente?')) return;

    try {
      const res = await fetch(`/api/admin/noticias/${id}`, { method: 'DELETE' });
      if (res.ok) {
        alert('Noticia eliminada correctamente.');
        fetchNoticiasList();
      } else {
        alert('Error al eliminar noticia.');
      }
    } catch (e) {
      console.error(e);
    }
  }

  async function manejarSubidaImagenes(e) {
    const files = Array.from(e.target.files);
    if (files.length === 0) return;

    el.previsualizacionImagenes.innerHTML = '';
    
    // Subir cada imagen secuencialmente
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      
      // Crear tarjeta de previsualización con spinner
      const previewCard = document.createElement('div');
      previewCard.style = 'position:relative; width:80px; height:80px; border:1px solid var(--border-color); border-radius:4px; overflow:hidden; display:flex; align-items:center; justify-content:center; background-color:#fff;';
      previewCard.innerHTML = '<i class="fa-solid fa-spinner fa-spin" style="color:var(--color-primary); font-size:1.2rem;"></i>';
      el.previsualizacionImagenes.appendChild(previewCard);

      try {
        const base64WebP = await procesarYConvertirAWebP(file);
        
        const res = await fetch('/api/admin/subir-imagen', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ imagenBase64: base64WebP })
        });
        
        if (!res.ok) {
          const errText = await res.text();
          let errMsg = 'Error al subir';
          try {
            const parsed = JSON.parse(errText);
            errMsg = parsed.error || errMsg;
          } catch (e) {}
          throw new Error(errMsg);
        }
        const data = await res.json();
        
        // Actualizar tarjeta con la imagen real
        previewCard.innerHTML = `<img src="${data.url}" style="width:100%; height:100%; object-fit:cover;"><span style="position:absolute; top:2px; right:2px; background:rgba(0,0,0,0.6); color:#fff; border-radius:50%; width:16px; height:16px; display:flex; align-items:center; justify-content:center; font-size:0.6rem; cursor:pointer;" onclick="this.parentElement.remove()">X</span>`;
        
        if (i === 0) {
          // La primera se usa para la portada
          el.noticiaImagen.value = data.url;
        } else {
          // Las siguientes se añaden al desarrollo (contenido)
          el.noticiaContenido.value += `\n<p><img src="${data.url}" alt="Imagen de la noticia" style="width:100%; border-radius:4px; margin:15px 0;"></p>\n`;
        }
      } catch (err) {
        console.error('Error al procesar archivo:', err);
        previewCard.innerHTML = '<i class="fa-solid fa-triangle-exclamation" style="color:var(--color-danger);"></i>';
      }
    }
  }

  // Helper para procesar imagen local en Canvas y exportar a WebP de 1200px max
  function procesarYConvertirAWebP(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (event) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d');
          
          const maxDimension = 1200;
          let width = img.width;
          let height = img.height;
          
          if (width > maxDimension || height > maxDimension) {
            if (width > height) {
              height = Math.round((height * maxDimension) / width);
              width = maxDimension;
            } else {
              width = Math.round((width * maxDimension) / height);
              height = maxDimension;
            }
          }
          
          canvas.width = width;
          canvas.height = height;
          ctx.drawImage(img, 0, 0, width, height);
          
          // Exportar a WebP
          const base64WebP = canvas.toDataURL('image/webp', 0.85);
          resolve(base64WebP);
        };
        img.onerror = (err) => reject(err);
        img.src = event.target.result;
      };
      reader.onerror = (err) => reject(err);
      reader.readAsDataURL(file);
    });
  }
  // ==========================================
  // GESTIÓN DE PUBLICIDAD (CRUD)
  // ==========================================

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

  async function fetchPublicidadesList() {
    try {
      const res = await fetch('/api/admin/publicidades?_t=' + Date.now());
      const publicidades = await res.json();
      
      el.pubTableBody.innerHTML = '';
      if (publicidades.length === 0) {
        el.pubTableBody.innerHTML = '<tr><td colspan="7" style="text-align:center; padding:30px;">No hay publicidades registradas.</td></tr>';
        return;
      }

      publicidades.forEach(pub => {
        const tr = document.createElement('tr');
        
        let tipoLabel = pub.tipo;
        if (pub.tipo === 'P-Superior') tipoLabel = 'P-Superior (Banner Superior 1200x200)';
        else if (pub.tipo === 'P-Superior-Fino') tipoLabel = 'P-Superior Fino (Banner Superior 1200x100)';
        else if (pub.tipo === 'P-Middle') tipoLabel = 'P-Middle (Banner Intermedio 700x200)';
        else if (pub.tipo === 'P-Middle-Fino') tipoLabel = 'P-Middle Fino (Banner Intermedio 700x100)';
        else if (pub.tipo === 'P3' || pub.tipo === 'lateral_radios') tipoLabel = 'Lateral: Debajo de Radios en Vivo';
        else if (pub.tipo === 'lateral_policiales') tipoLabel = 'Lateral: Debajo de Policiales';
        else if (pub.tipo === 'lateral_clima') tipoLabel = 'Lateral: Debajo de Clima Semanal';
        else if (pub.tipo === 'lateral_mercados') tipoLabel = 'Lateral: Debajo de Mercados';
        else if (pub.tipo === 'lateral_curiosidades') tipoLabel = 'Lateral: Debajo de Curiosidades';
        else if (pub.tipo === 'P4' || pub.tipo === 'lateral_mascotas') tipoLabel = 'Lateral: Debajo de Mascotas';
        else if (pub.tipo === 'lateral_editorial') tipoLabel = 'Lateral: Debajo de Editorial';
        else if (pub.tipo === 'popup') tipoLabel = 'Popup de Bienvenida';
        else if (pub.tipo.startsWith('banner_cat_')) {
          const catSlug = pub.tipo.replace('banner_cat_', '');
          tipoLabel = `Debajo de: ${catSlug.charAt(0).toUpperCase() + catSlug.slice(1).replace(/-/g, ' ')}`;
        } else if (pub.tipo.startsWith('P-Cat-')) {
          const num = pub.tipo.replace('P-Cat-', '');
          tipoLabel = `Debajo de Categoría #${num}`;
        } else {
          tipoLabel = pub.tipo.replace('banner_', 'Banner ').replace('popup', 'Popup Flotante').replace('lateral_', 'Lateral: ');
        }

        const urls = parseUrlsPublicidad(pub.url_archivo);
        const firstUrl = urls[0] || '';
        let thumbHtml = '<div style="width:70px; height:45px; background:var(--bg-tertiary); display:flex; align-items:center; justify-content:center; border-radius:4px; font-size:10px; color:var(--text-muted); margin:0 auto;">Sin archivo</div>';
        
        if (firstUrl) {
          const isVid = pub.formato === 'video' || firstUrl.match(/\.(mp4|webm|ogg)$/i);
          if (isVid) {
            thumbHtml = `<video src="${firstUrl}" style="max-width:80px; max-height:48px; border-radius:4px; border:1px solid var(--border-color); object-fit:contain; display:block; margin:0 auto;" muted></video>`;
          } else {
            thumbHtml = `<img src="${firstUrl}" style="max-width:80px; max-height:48px; border-radius:4px; border:1px solid var(--border-color); object-fit:contain; display:block; margin:0 auto;" alt="Anuncio">`;
          }
        }

        if (urls.length > 1) {
          thumbHtml = `
            <div style="position:relative; display:inline-block;">
              ${thumbHtml}
              <span style="position:absolute; bottom:-4px; right:-4px; background:var(--color-orange); color:#fff; font-size:9px; padding:1px 5px; border-radius:8px; font-weight:700; box-shadow:0 1px 2px rgba(0,0,0,0.3);" title="${urls.length} archivos en rotación">+${urls.length}</span>
            </div>
          `;
        }

        const isActivo = pub.activo === 1;

        tr.innerHTML = `
          <td style="text-align:center; vertical-align:middle;">${thumbHtml}</td>
          <td style="font-weight:600">${pub.nombre}</td>
          <td><span style="font-size:0.82rem; color:var(--text-secondary);">${tipoLabel}</span></td>
          <td><span class="badge badge-published" style="background-color:var(--bg-tertiary); color:var(--text-secondary); text-transform:uppercase">${pub.formato}</span></td>
          <td><a href="${pub.url_destino}" target="_blank" style="color:var(--color-primary); text-decoration:underline; font-size:0.8rem; display:inline-block; max-width:180px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${pub.url_destino}</a></td>
          <td style="text-align:center; vertical-align:middle;">
            <button type="button" class="btn btn-toggle-visibilidad" data-id="${pub.id}" data-activo="${pub.activo}" style="padding:5px 12px; font-size:0.75rem; border-radius:14px; cursor:pointer; font-weight:600; border:1px solid ${isActivo ? '#10b981' : '#ef4444'}; background:${isActivo ? '#ecfdf5' : '#fef2f2'}; color:${isActivo ? '#059669' : '#dc2626'}; transition:all 0.2s;" title="Clic para ${isActivo ? 'Ocultar' : 'Mostrar'}">
              <i class="fa-solid ${isActivo ? 'fa-eye' : 'fa-eye-slash'}"></i> ${isActivo ? 'Visible (Activo)' : 'Oculto (Inactivo)'}
            </button>
          </td>
          <td style="text-align:center; vertical-align:middle;">
            <div style="display:flex; gap:6px; justify-content:center;">
              <button class="btn btn-outline btn-editar" title="Editar Campaña" style="padding:5px 9px; font-size:0.8rem;"><i class="fa-regular fa-pen-to-square"></i></button>
              <button class="btn btn-danger btn-eliminar" title="Eliminar Publicidad" style="padding:5px 9px; font-size:0.8rem;"><i class="fa-regular fa-trash-can"></i></button>
            </div>
          </td>
        `;

        tr.querySelector('.btn-toggle-visibilidad').addEventListener('click', () => toggleVisibilidadPublicidad(pub));
        tr.querySelector('.btn-editar').addEventListener('click', () => abrirModalPublicidad(pub));
        tr.querySelector('.btn-eliminar').addEventListener('click', () => eliminarPublicidad(pub.id));

        el.pubTableBody.appendChild(tr);
      });
    } catch (e) {
      console.error('Error al cargar listado de anuncios:', e);
      el.pubTableBody.innerHTML = '<tr><td colspan="7" style="text-align:center; color:var(--color-danger)">Error al cargar publicidades.</td></tr>';
    }
  }

  async function toggleVisibilidadPublicidad(pub) {
    const nuevoEstado = pub.activo === 1 ? 0 : 1;
    const payload = {
      nombre: pub.nombre,
      tipo: pub.tipo,
      formato: pub.formato,
      url_archivo: pub.url_archivo,
      url_destino: pub.url_destino,
      activo: nuevoEstado
    };

    try {
      const res = await fetch(`/api/admin/publicidades/${pub.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        fetchPublicidadesList();
      } else {
        alert('No se pudo cambiar el estado de visibilidad.');
      }
    } catch (err) {
      console.error('Error al togglear visibilidad:', err);
    }
  }

  function abrirModalPublicidad(pub = null) {
    el.formPublicidad.reset();
    el.previsualizacionPub.innerHTML = '';
    
    if (pub) {
      document.getElementById('modal-publicidad-title').textContent = 'Editar Publicidad';
      el.pubId.value = pub.id;
      el.pubNombre.value = pub.nombre;
      el.pubTipo.value = pub.tipo;
      el.pubFormato.value = pub.formato;
      el.pubUrlArchivo.value = pub.url_archivo;
      el.pubUrlDestino.value = pub.url_destino;
      el.pubActivo.checked = pub.activo === 1;

      // Mostrar previsualización
      actualizarPrevisualizacionPub(pub.url_archivo, pub.formato);
    } else {
      document.getElementById('modal-publicidad-title').textContent = 'Crear Nueva Publicidad';
      el.pubId.value = '';
      el.pubActivo.checked = true;
    }

    abrirModal('modal-publicidad');
  }

  function actualizarPrevisualizacionPub(urlsString, formato) {
    el.previsualizacionPub.innerHTML = '';
    if (!urlsString) return;
    
    const urls = parseUrlsPublicidad(urlsString);
    if (urls.length === 0) return;

    const container = document.createElement('div');
    container.style.display = 'flex';
    container.style.flexDirection = 'column';
    container.style.gap = '10px';
    container.style.width = '100%';

    const headerNote = document.createElement('div');
    headerNote.style.display = 'flex';
    headerNote.style.justifyContent = 'space-between';
    headerNote.style.alignItems = 'center';
    headerNote.style.fontSize = '0.8rem';
    headerNote.style.color = 'var(--text-secondary)';
    headerNote.innerHTML = `<span><strong>${urls.length} archivo(s) cargado(s)</strong></span><span style="font-size:0.75rem; color:var(--text-muted)">Puedes eliminar individualmente</span>`;
    container.appendChild(headerNote);

    const itemsWrapper = document.createElement('div');
    itemsWrapper.style.display = 'flex';
    itemsWrapper.style.flexDirection = 'column';
    itemsWrapper.style.gap = '8px';

    urls.forEach((url, index) => {
      const item = document.createElement('div');
      item.style.display = 'flex';
      item.style.alignItems = 'center';
      item.style.justifyContent = 'space-between';
      item.style.padding = '8px 12px';
      item.style.border = '1px solid var(--border-color)';
      item.style.borderRadius = '6px';
      item.style.background = 'var(--bg-secondary)';
      item.style.gap = '12px';
      
      let mediaHtml = '';
      const isVid = formato === 'video' || url.match(/\.(mp4|webm|ogg)$/i);
      if (isVid) {
        mediaHtml = `<video src="${url}" autoplay loop muted playsinline style="max-width:110px; max-height:60px; border-radius:4px; display:block; object-fit:contain;"></video>`;
      } else {
        mediaHtml = `<img src="${url}" style="max-width:110px; max-height:60px; border-radius:4px; display:block; object-fit:contain;" alt="Banner #${index+1}">`;
      }

      item.innerHTML = `
        <div style="display:flex; align-items:center; gap:12px; flex:1; overflow:hidden;">
          <span style="background:var(--color-primary); color:#fff; font-size:11px; padding:2px 6px; border-radius:4px; font-weight:bold;">#${index+1}</span>
          <div style="width:110px; height:60px; display:flex; align-items:center; justify-content:center; background:var(--bg-tertiary); border-radius:4px; overflow:hidden;">
            ${mediaHtml}
          </div>
          <div style="font-size:0.78rem; color:var(--text-secondary); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; flex:1;">
            ${url.startsWith('data:') ? 'Archivo local (Base64)' : url}
          </div>
        </div>
        <button type="button" class="btn btn-outline btn-eliminar-archivo" data-index="${index}" style="padding:4px 8px; font-size:0.75rem; color:var(--color-danger); border-color:var(--color-danger); cursor:pointer;" title="Eliminar este archivo">
          <i class="fa-solid fa-trash-can"></i> Quitar
        </button>
      `;

      item.querySelector('.btn-eliminar-archivo').addEventListener('click', () => {
        const nuevasUrls = urls.filter((_, i) => i !== index);
        const nuevoTexto = nuevasUrls.join('\n');
        el.pubUrlArchivo.value = nuevoTexto;
        actualizarPrevisualizacionPub(nuevoTexto, formato);
      });

      itemsWrapper.appendChild(item);
    });

    container.appendChild(itemsWrapper);

    if (urls.length > 1) {
      const tip = document.createElement('div');
      tip.style.fontSize = '0.78rem';
      tip.style.color = 'var(--color-primary)';
      tip.style.fontWeight = '500';
      tip.style.padding = '6px 8px';
      tip.style.background = 'rgba(var(--color-primary-rgb, 37, 99, 235), 0.08)';
      tip.style.borderRadius = '4px';
      tip.innerHTML = `<i class="fa-solid fa-arrows-rotate"></i> <strong>Rotación activa:</strong> Se mostrarán uno tras otro con animación continua en el diario.`;
      container.appendChild(tip);
    }

    el.previsualizacionPub.appendChild(container);
  }

  async function subirArchivoUnico(file) {
    // 1. Si Cloudinary está configurado, intentar primero
    if (appConfigs.cloudinary_cloud_name && appConfigs.cloudinary_upload_preset) {
      try {
        const formData = new FormData();
        formData.append('file', file);
        formData.append('upload_preset', appConfigs.cloudinary_upload_preset);

        const uploadRes = await fetch(`https://api.cloudinary.com/v1_1/${appConfigs.cloudinary_cloud_name}/auto/upload`, {
          method: 'POST',
          body: formData
        });

        if (uploadRes.ok) {
          const data = await uploadRes.json();
          if (data.secure_url) return data.secure_url;
        }
      } catch (cloudinaryErr) {
        console.warn('Fallo Cloudinary, intentando backend:', cloudinaryErr.message);
      }
    }

    // 2. Subir vía backend
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = async (event) => {
        const base64Content = event.target.result;
        try {
          const res = await fetch('/api/admin/subir-archivo', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ archivoBase64: base64Content })
          });
          
          if (!res.ok) {
            const errText = await res.text();
            let errMsg = 'Error en servidor';
            try {
              const parsed = JSON.parse(errText);
              errMsg = parsed.error || errMsg;
            } catch (e) {}
            console.warn('Subida backend falló, usando Base64 directo:', errMsg);
            return resolve(base64Content);
          }
          const data = await res.json();
          if (data.url) {
            resolve(data.url);
          } else {
            resolve(base64Content);
          }
        } catch (err) {
          console.warn('Error en fetch backend, usando Base64 directo:', err);
          resolve(base64Content);
        }
      };
      reader.onerror = (err) => reject(err);
      reader.readAsDataURL(file);
    });
  }

  async function manejarSubidaPublicidad(e) {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    el.previsualizacionPub.innerHTML = `<div style="display:flex; align-items:center; gap:8px; color:var(--color-primary); font-size:0.85rem;"><i class="fa-solid fa-spinner fa-spin fa-lg"></i> Subiendo ${files.length} archivo(s)...</div>`;

    try {
      const urlsSubidas = [];
      let tieneVideo = false;
      let tieneGif = false;

      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        el.previsualizacionPub.innerHTML = `<div style="display:flex; align-items:center; gap:8px; color:var(--color-primary); font-size:0.85rem;"><i class="fa-solid fa-spinner fa-spin fa-lg"></i> Subiendo archivo ${i + 1} de ${files.length} (${file.name})...</div>`;
        
        if (file.type.startsWith('video/')) tieneVideo = true;
        if (file.type.includes('gif')) tieneGif = true;

        const url = await subirArchivoUnico(file);
        urlsSubidas.push(url);
      }

      // Detectar formato basándose en los archivos subidos
      if (tieneVideo) {
        el.pubFormato.value = 'video';
      } else if (tieneGif) {
        el.pubFormato.value = 'gif';
      } else {
        el.pubFormato.value = 'imagen';
      }

      // Combinar con URLs existentes si las hay
      const existentes = parseUrlsPublicidad(el.pubUrlArchivo.value);
      const combinadas = [...existentes, ...urlsSubidas];
      const urlsFinales = combinadas.join('\n');
      
      el.pubUrlArchivo.value = urlsFinales;
      actualizarPrevisualizacionPub(urlsFinales, el.pubFormato.value);
    } catch (err) {
      console.error('Error al subir archivos de publicidad:', err);
      el.previsualizacionPub.innerHTML = `<span style="color:var(--color-danger); font-size:0.85rem;"><i class="fa-solid fa-triangle-exclamation"></i> Error al subir: ${err.message}</span>`;
    }
  }

  async function guardarPublicidad(e) {
    e.preventDefault();
    
    const id = el.pubId.value;
    const payload = {
      nombre: el.pubNombre.value.trim(),
      tipo: el.pubTipo.value,
      formato: el.pubFormato.value,
      url_archivo: el.pubUrlArchivo.value.trim(),
      url_destino: el.pubUrlDestino.value.trim(),
      activo: el.pubActivo.checked ? 1 : 0
    };

    if (!payload.nombre || !payload.url_archivo || !payload.url_destino) {
      alert('Por favor, completa todos los campos requeridos (nombre, archivo y enlace).');
      return;
    }

    const method = id ? 'PUT' : 'POST';
    const endpoint = id ? `/api/admin/publicidades/${id}` : '/api/admin/publicidades';

    try {
      const res = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (res.ok) {
        alert(id ? 'Anuncio publicitario modificado correctamente.' : 'Anuncio publicitario creado correctamente.');
        cerrarModal('modal-publicidad');
        fetchPublicidadesList();
      } else {
        alert('Error al guardar el anuncio publicitario.');
      }
    } catch (err) {
      console.error(err);
      alert('Error de conexión.');
    }
  }

  async function eliminarPublicidad(id) {
    if (!confirm('¿Seguro que deseas eliminar esta publicidad permanentemente?')) return;

    try {
      const res = await fetch(`/api/admin/publicidades/${id}`, { method: 'DELETE' });
      if (res.ok) {
        alert('Publicidad eliminada correctamente.');
        fetchPublicidadesList();
      } else {
        alert('Error al eliminar la publicidad.');
      }
    } catch (e) {
      console.error(e);
    }
  }

  // ==========================================
  // CONFIGURACIÓN DE DISEÑOS DE CATEGORÍAS
  // ==========================================

  async function enviarOrdenesBulk(catsList) {
    try {
      const payload = catsList.map(c => ({
        id: c.id,
        posicion_home: c.posicion_home || 'izquierda',
        orden: c.orden
      }));
      const res = await fetch('/api/admin/categorias-bulk', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        fetchCategoriasConfigList();
      } else {
        alert('Error al reordenar las categorías.');
      }
    } catch (err) {
      console.error('Error en bulk update:', err);
      alert('Error de conexión al reordenar.');
    }
  }

  async function fetchCategoriasConfigList() {
    try {
      const res = await fetch('/api/categorias?_t=' + Date.now());
      const cats = await res.json();
      
      el.categoriasIzquierdaTableBody.innerHTML = '';
      el.categoriasDerechaTableBody.innerHTML = '';
      
      // Filtrar páginas virtuales
      const catsFiltradas = cats.filter(c => c.slug !== 'quienes-somos' && c.slug !== 'contacto');

      // Separar por ubicación
      const catsIzquierda = catsFiltradas.filter(c => c.posicion_home !== 'derecha');
      const catsDerecha = catsFiltradas.filter(c => c.posicion_home === 'derecha');

      // Ordenar ascendentemente
      catsIzquierda.sort((a, b) => (a.orden || 0) - (b.orden || 0) || a.id - b.id);
      catsDerecha.sort((a, b) => (a.orden || 0) - (b.orden || 0) || a.id - b.id);

      // Renderizar tablas
      renderTablaCategoriasGrupo(catsIzquierda, el.categoriasIzquierdaTableBody);
      renderTablaCategoriasGrupo(catsDerecha, el.categoriasDerechaTableBody);

    } catch (e) {
      console.error('Error al cargar configurador de categorías:', e);
      el.categoriasIzquierdaTableBody.innerHTML = '<tr><td colspan="6" style="text-align:center; color:var(--color-danger)">Error al cargar categorías.</td></tr>';
      el.categoriasDerechaTableBody.innerHTML = '<tr><td colspan="6" style="text-align:center; color:var(--color-danger)">Error al cargar categorías.</td></tr>';
    }
  }

  function renderTablaCategoriasGrupo(list, container) {
    if (list.length === 0) {
      container.innerHTML = '<tr><td colspan="6" style="text-align:center; color:var(--text-muted); padding: 15px;">No hay categorías en esta ubicación.</td></tr>';
      return;
    }

    list.forEach((cat, index) => {
      const tr = document.createElement('tr');
      
      let disenoLabel = 'Grilla (3 Columnas)';
      if (cat.diseno_home === 'grid-2col') disenoLabel = 'Grilla (2 Columnas)';
      else if (cat.diseno_home === 'carousel') disenoLabel = 'Carrusel horizontal';
      else if (cat.diseno_home === 'list') disenoLabel = 'Lista compacta';
      else if (cat.diseno_home === 'featured') disenoLabel = 'Destacada + Lista';
      else if (cat.diseno_home === 'mosaic') disenoLabel = 'Mosaico asimétrico';
      else if (cat.diseno_home === 'large-image') disenoLabel = 'Foto Grande (1 Col)';
      else if (cat.diseno_home === 'title-overlay') disenoLabel = 'Título s/ Foto (1 Col)';
      else if (cat.diseno_home === 'carousel-infinite') disenoLabel = 'Carrusel Infinito (3 Cols)';

      const isFirst = index === 0;
      const isLast = index === list.length - 1;

      tr.innerHTML = `
        <td style="font-weight:600">${cat.nombre}</td>
        <td><code style="background-color:var(--bg-tertiary); padding:2px 6px; border-radius:2px;">${cat.slug}</code></td>
        <td style="font-weight:500;">${disenoLabel}</td>
        <td style="font-weight:600; text-align:center;">${cat.limite_home}</td>
        <td style="font-weight:600; text-align:center;">${cat.orden || 0}</td>
        <td>
          <div style="display: flex; gap: 6px; justify-content: center; align-items: center;">
            <button class="btn btn-outline btn-subir" style="padding:4px 8px; font-size:0.75rem;" ${isFirst ? 'disabled' : ''} title="Subir orden">
              <i class="fa-solid fa-arrow-up"></i>
            </button>
            <button class="btn btn-outline btn-bajar" style="padding:4px 8px; font-size:0.75rem;" ${isLast ? 'disabled' : ''} title="Bajar orden">
              <i class="fa-solid fa-arrow-down"></i>
            </button>
            <button class="btn btn-outline btn-editar" style="padding:4px 8px; font-size:0.75rem;" title="Ajustar diseño">
              <i class="fa-solid fa-sliders"></i> Ajustar
            </button>
          </div>
        </td>
      `;

      tr.querySelector('.btn-editar').addEventListener('click', () => abrirModalCategoriaConfig(cat));
      
      if (!isFirst) {
        tr.querySelector('.btn-subir').addEventListener('click', () => {
          const newList = [...list];
          const temp = newList[index];
          newList[index] = newList[index - 1];
          newList[index - 1] = temp;
          
          newList.forEach((c, idx) => { c.orden = idx; });
          enviarOrdenesBulk(newList);
        });
      }

      if (!isLast) {
        tr.querySelector('.btn-bajar').addEventListener('click', () => {
          const newList = [...list];
          const temp = newList[index];
          newList[index] = newList[index + 1];
          newList[index + 1] = temp;
          
          newList.forEach((c, idx) => { c.orden = idx; });
          enviarOrdenesBulk(newList);
        });
      }

      container.appendChild(tr);
    });
  }

  function abrirModalCategoriaConfig(cat) {
    el.formCategoriaConfig.reset();
    
    el.catConfigId.value = cat.id;
    el.catConfigNombre.value = cat.nombre;
    el.catConfigDiseno.value = cat.diseno_home || 'grid';
    el.catConfigLimite.value = cat.limite_home || 3;
    el.catConfigPosicion.value = cat.posicion_home || 'izquierda';
    el.catConfigOrden.value = cat.orden || 0;

    abrirModal('modal-categoria-config');
  }

  async function guardarCategoriaConfig(e) {
    e.preventDefault();
    
    const id = el.catConfigId.value;
    const payload = {
      diseno_home: el.catConfigDiseno.value,
      limite_home: parseInt(el.catConfigLimite.value),
      posicion_home: el.catConfigPosicion.value,
      orden: parseInt(el.catConfigOrden.value) || 0
    };

    if (isNaN(payload.limite_home) || payload.limite_home < 1) {
      alert('La cantidad de noticias debe ser un número mayor a 0.');
      return;
    }

    try {
      const res = await fetch(`/api/admin/categorias/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (res.ok) {
        alert('Configuración de visualización de categoría guardada correctamente.');
        cerrarModal('modal-categoria-config');
        fetchCategoriasConfigList();
      } else {
        alert('Error al guardar la configuración.');
      }
    } catch (err) {
      console.error(err);
      alert('Error de conexión.');
    }
  }

  // Guardar elementos en la estructura del modal
  el.modalNoticiaTitle = document.getElementById('modal-noticia-title');

  // ==========================================
  // MÓDULO TELEGRAM VIDEO NEWS (APTO TODO PÚBLICO)
  // ==========================================
  let tgPreviewState = null;
  let tgPresetsLoaded = false;

  function esFuenteTelegramAdmin(urlFeed) {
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

  function mostrarStatusTelegram(tipo, mensajeHtml) {
    if (!el.tgStatusBanner) return;
    const estilos = {
      info: { bg: '#eff6ff', border: '#3b82f6', color: '#1e3a8a' },
      success: { bg: '#f0fdf4', border: '#16a34a', color: '#166534' },
      error: { bg: '#fef2f2', border: '#dc2626', color: '#991b1b' }
    };
    const st = estilos[tipo] || estilos.info;
    el.tgStatusBanner.style.display = 'block';
    el.tgStatusBanner.style.background = st.bg;
    el.tgStatusBanner.style.borderLeft = `4px solid ${st.border}`;
    el.tgStatusBanner.style.color = st.color;
    el.tgStatusBanner.innerHTML = mensajeHtml;
  }

  function escapeHtmlAdmin(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getTelegramRequestParams(extra = {}) {
    return {
      channel_input: el.tgChannelInput ? el.tgChannelInput.value.trim() : '',
      bot_token: el.tgBotToken ? el.tgBotToken.value.trim() : '',
      categoria_id: el.tgCategoria && el.tgCategoria.value ? parseInt(el.tgCategoria.value, 10) : undefined,
      cover_style: el.tgCoverStyle ? el.tgCoverStyle.value : 'viral_red',
      cover_play_icon: el.tgCoverPlay ? el.tgCoverPlay.checked : true,
      tone: el.tgTone ? el.tgTone.value : 'fun_curious',
      estado: el.tgEstado ? el.tgEstado.value : 'publicado',
      limit: el.tgLimit ? Math.max(1, Math.min(10, parseInt(el.tgLimit.value, 10) || 3)) : 3,
      ai_enabled: el.tgAiEnabled ? el.tgAiEnabled.checked : true,
      ...extra
    };
  }

  async function initTelegramSection() {
    if (!tgPresetsLoaded) {
      try {
        const res = await fetch('/api/admin/telegram/presets?_t=' + Date.now());
        if (res.ok) {
          const data = await res.json();
          if (data.recommended_channels && el.tgQuickChannels) {
            el.tgQuickChannels.innerHTML = data.recommended_channels
              .map(
                (ch) =>
                  `<button type="button" class="btn btn-secondary btn-sm tg-quick-btn" data-channel="@${escapeHtmlAdmin(ch.slug)}" title="${escapeHtmlAdmin(ch.description)}">@${escapeHtmlAdmin(ch.slug)}</button>`
              )
              .join('');
          }
          if (data.recommended_channels && el.tgModalQuickChannels) {
            el.tgModalQuickChannels.innerHTML = data.recommended_channels
              .map(
                (ch) =>
                  `<button type="button" class="btn btn-outline tg-modal-quick-btn" data-channel="@${escapeHtmlAdmin(ch.slug)}" data-name="${escapeHtmlAdmin(ch.label)}" title="${escapeHtmlAdmin(ch.description)}" style="padding:3px 8px; font-size:0.72rem;">@${escapeHtmlAdmin(ch.slug)}</button>`
              )
              .join('');
          }
          if (data.cover_styles && el.tgCoverStyle) {
            const currentCover = el.tgCoverStyle.value;
            el.tgCoverStyle.innerHTML = data.cover_styles
              .map((s) => `<option value="${escapeHtmlAdmin(s.id)}">${escapeHtmlAdmin(s.label)}</option>`)
              .join('');
            if (currentCover) el.tgCoverStyle.value = currentCover;
          }
          if (data.tone_options && el.tgTone) {
            const currentTone = el.tgTone.value;
            el.tgTone.innerHTML = data.tone_options
              .map((t) => `<option value="${escapeHtmlAdmin(t.id)}">${escapeHtmlAdmin(t.label)}</option>`)
              .join('');
            if (currentTone) el.tgTone.value = currentTone;
          }
          if (data.default_categoria && data.default_categoria.id && el.tgCategoria) {
            el.tgCategoria.value = String(data.default_categoria.id);
          }
          tgPresetsLoaded = true;
        }
      } catch (e) {
        console.warn('No se pudieron cargar los presets de Telegram:', e.message);
      }
    }
    fetchTelegramCampanas();
  }

  async function scrapearTelegramPreview(videoIndex) {
    const params = getTelegramRequestParams(videoIndex !== undefined ? { video_index: videoIndex } : {});
    if (!params.channel_input && !params.bot_token) {
      mostrarStatusTelegram('error', 'Ingresá un canal de Telegram (ej: <strong>@UnDatoCurioso</strong>) o un Token de Bot.');
      return;
    }

    const originalText = el.btnTgPreview ? el.btnTgPreview.innerHTML : '';
    if (el.btnTgPreview) {
      el.btnTgPreview.disabled = true;
      el.btnTgPreview.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Scrapeando y generando portada...';
    }
    mostrarStatusTelegram('info', '<i class="fa-solid fa-spinner fa-spin"></i> Conectando con Telegram, aplicando filtro <strong>Apto Todo Público (sin links ni juego/pagos)</strong> y creando portada HD 1280×720...');

    try {
      const res = await fetch('/api/admin/telegram/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params)
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo previsualizar el canal/bot.');
      }

      tgPreviewState = data;
      renderTelegramPreviewStage(data);
      const modelLabel = data.news_package && data.news_package.model_used ? data.news_package.model_used : 'local';
      mostrarStatusTelegram(
        'success',
        `<strong>¡Listo!</strong> Video apto todo público verificado, portada 1280×720 generada y redacción preparada (<code>${escapeHtmlAdmin(modelLabel)}</code>). Revisá o editá el título y hacé clic en <strong>Publicar Noticia en el Diario</strong>.`
      );
    } catch (err) {
      mostrarStatusTelegram('error', `<strong>Atención:</strong> ${escapeHtmlAdmin(err.message)}`);
    } finally {
      if (el.btnTgPreview) {
        el.btnTgPreview.disabled = false;
        el.btnTgPreview.innerHTML = originalText;
      }
    }
  }

  function renderTelegramPreviewStage(data) {
    if (!el.tgPreviewStage) return;
    el.tgPreviewStage.style.display = 'block';

    const ch = data.channel || {};
    if (el.tgChannelSummary) {
      el.tgChannelSummary.innerHTML = `Canal/Bot: <strong>${escapeHtmlAdmin(ch.title || ch.slug || 'Telegram')}</strong> • Videos aptos encontrados: <strong>${ch.total_found || 0}</strong>`;
    }
    if (el.tgRejectedSummary) {
      if (ch.rejected_count > 0) {
        const motivos = (ch.rejected_reasons || []).map((r) => escapeHtmlAdmin(r.motivo)).join(' | ');
        el.tgRejectedSummary.style.display = 'block';
        el.tgRejectedSummary.innerHTML = `<i class="fa-solid fa-shield-halved"></i> ${ch.rejected_count} video(s) bloqueados por filtro de seguridad: ${motivos}`;
      } else {
        el.tgRejectedSummary.style.display = 'none';
      }
    }

    if (el.tgVideoSelector && Array.isArray(data.videos)) {
      el.tgVideoSelector.innerHTML = '';
      let selectedIdx = 0;
      data.videos.forEach((v, idx) => {
        const opt = document.createElement('option');
        opt.value = String(idx);
        const snippet = (v.clean_caption || `Video ${idx + 1}`).slice(0, 55);
        opt.textContent = `#${idx + 1} (${v.duration || 'Clip'}) ${snippet}${snippet.length >= 55 ? '...' : ''}`;
        if (data.video && v.post_id === data.video.post_id) {
          selectedIdx = idx;
        }
        el.tgVideoSelector.appendChild(opt);
      });
      el.tgVideoSelector.value = String(selectedIdx);
    }

    if (el.tgPreviewCover) {
      el.tgPreviewCover.src = data.cover_preview_url ? `${data.cover_preview_url}?t=${Date.now()}` : '';
    }
    if (el.tgPreviewVideo) {
      const videoUrl = data.video ? data.video.video_url || '' : '';
      el.tgPreviewVideo.src = videoUrl;
      el.tgPreviewVideo.poster = data.cover_preview_url || '';
      if (!videoUrl) {
        el.tgPreviewVideo.setAttribute('title', 'Sin URL reproducible directa en este preview');
      }
    }

    const pkg = data.news_package || {};
    if (el.tgEditTitle) el.tgEditTitle.value = pkg.title || '';
    if (el.tgEditLead) el.tgEditLead.value = pkg.lead || '';
    if (el.tgEditBody) el.tgEditBody.value = pkg.body_html || '';

    if (el.tgPreviewHashtags) {
      const tags = Array.isArray(pkg.hashtags) ? pkg.hashtags : [];
      el.tgPreviewHashtags.innerHTML = tags.length
        ? tags
            .map(
              (t) =>
                `<span style="background:#e2e8f0; color:#1e293b; padding:4px 10px; border-radius:999px; font-size:0.75rem; font-weight:600;">#${escapeHtmlAdmin(t)}</span>`
            )
            .join('')
        : '<span style="font-size:0.78rem; color:var(--text-muted);">Sin etiquetas</span>';
    }
  }

  async function publicarNoticiaDesdeTelegram() {
    if (!tgPreviewState || !tgPreviewState.video) {
      mostrarStatusTelegram('error', 'Primero hacé clic en <strong>Scrapear Video y Generar Portada</strong>.');
      return;
    }

    const originalText = el.btnTgPublicar ? el.btnTgPublicar.innerHTML : '';
    if (el.btnTgPublicar) {
      el.btnTgPublicar.disabled = true;
      el.btnTgPublicar.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Descargando video y publicando...';
    }

    try {
      const params = getTelegramRequestParams();
      const payload = {
        video: tgPreviewState.video,
        news_package: {
          ...tgPreviewState.news_package,
          title: el.tgEditTitle ? el.tgEditTitle.value.trim() : '',
          lead: el.tgEditLead ? el.tgEditLead.value.trim() : '',
          body_html: el.tgEditBody ? el.tgEditBody.value.trim() : ''
        },
        cover_url: tgPreviewState.cover_preview_url || '',
        cover_style: params.cover_style,
        cover_play_icon: params.cover_play_icon,
        categoria_id: params.categoria_id,
        estado: params.estado
      };

      const res = await fetch('/api/admin/telegram/publicar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Error al publicar la noticia.');
      }

      const n = data.noticia || {};
      mostrarStatusTelegram(
        'success',
        `<strong>¡Noticia publicada!</strong> "${escapeHtmlAdmin(n.titulo)}" guardada en <strong>${escapeHtmlAdmin(n.categoria_nombre || 'Entretenimiento y Curiosidades')}</strong> (estado: ${escapeHtmlAdmin(n.estado)}). <a href="/" target="_blank" style="color:inherit; text-decoration:underline; font-weight:700;">Ver en el Diario</a>`
      );
    } catch (err) {
      mostrarStatusTelegram('error', `<strong>Error al publicar:</strong> ${escapeHtmlAdmin(err.message)}`);
    } finally {
      if (el.btnTgPublicar) {
        el.btnTgPublicar.disabled = false;
        el.btnTgPublicar.innerHTML = originalText;
      }
    }
  }

  async function importarLoteDesdeTelegram() {
    const params = getTelegramRequestParams();
    if (!params.channel_input && !params.bot_token) {
      mostrarStatusTelegram('error', 'Ingresá un canal de Telegram o un Token de Bot para importar.');
      return;
    }

    const originalText = el.btnTgImportarLote ? el.btnTgImportarLote.innerHTML : '';
    if (el.btnTgImportarLote) {
      el.btnTgImportarLote.disabled = true;
      el.btnTgImportarLote.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Importando lote...';
    }
    mostrarStatusTelegram('info', `<i class="fa-solid fa-spinner fa-spin"></i> Scrapeando hasta ${params.limit} videos aptos todo público, generando portadas 1280×720 y redactando notas...`);

    try {
      const res = await fetch('/api/admin/telegram/importar-lote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params)
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo completar la importación.');
      }

      const listaTitulos = (data.noticias || [])
        .map((n) => `<li>${escapeHtmlAdmin(n.titulo)} <em>(${escapeHtmlAdmin(n.estado)})</em></li>`)
        .join('');
      mostrarStatusTelegram(
        'success',
        `<strong>${escapeHtmlAdmin(data.message)}</strong>${listaTitulos ? `<ul style="margin:8px 0 0 18px;">${listaTitulos}</ul>` : ''}`
      );
    } catch (err) {
      mostrarStatusTelegram('error', `<strong>Error en importación:</strong> ${escapeHtmlAdmin(err.message)}`);
    } finally {
      if (el.btnTgImportarLote) {
        el.btnTgImportarLote.disabled = false;
        el.btnTgImportarLote.innerHTML = originalText;
      }
    }
  }

  function getDefaultEntretenimientoCatId() {
    const match = categorias.find((cat) => {
      const slug = (cat.slug || '').toLowerCase();
      const nombre = (cat.nombre || '').toLowerCase();
      return slug === 'entretenimiento-y-curiosidades' || nombre.includes('entretenimiento') || nombre.includes('curiosidades');
    });
    return match ? String(match.id) : (categorias[0] ? String(categorias[0].id) : '');
  }

  function normalizarFuenteTelegramModal(rawVal) {
    const val = String(rawVal || '').trim();
    if (!val) return '';
    if (/^[A-Za-z0-9_]{3,}$/.test(val)) {
      return '@' + val;
    }
    return val;
  }

  function abrirModalCampanaTg(campana = null) {
    if (!el.formCampanaTg) return;
    el.formCampanaTg.reset();

    if (campana) {
      if (el.modalCampanaTgTitle) el.modalCampanaTgTitle.textContent = 'Editar Campaña';
      if (el.tgCampanaId) el.tgCampanaId.value = campana.id;
      if (el.tgCampanaNombre) el.tgCampanaNombre.value = campana.nombre || '';
      if (el.tgCampanaFeed) el.tgCampanaFeed.value = campana.url_feed || '';
      if (el.tgCampanaCategoria) el.tgCampanaCategoria.value = String(campana.categoria_id || getDefaultEntretenimientoCatId());
      if (el.tgCampanaLimite) el.tgCampanaLimite.value = campana.limite_por_ejecucion || 3;
      if (el.tgCampanaFrecuencia) el.tgCampanaFrecuencia.value = String(campana.frecuencia_minutos || 60);
      if (el.tgCampanaEstado) el.tgCampanaEstado.value = campana.estado === 'pausada' ? 'pausada' : 'activa';
      if (el.tgCampanaAutoReformular) el.tgCampanaAutoReformular.checked = campana.auto_reformular == 1;
      if (el.tgCampanaAutoPublicar) el.tgCampanaAutoPublicar.checked = campana.auto_publicar == 1;
    } else {
      if (el.modalCampanaTgTitle) el.modalCampanaTgTitle.textContent = 'Agregar Nueva Campaña';
      if (el.tgCampanaId) el.tgCampanaId.value = '';
      if (el.tgCampanaNombre) el.tgCampanaNombre.value = '';
      if (el.tgCampanaFeed) el.tgCampanaFeed.value = '';
      if (el.tgCampanaCategoria) el.tgCampanaCategoria.value = getDefaultEntretenimientoCatId();
      if (el.tgCampanaLimite) el.tgCampanaLimite.value = 3;
      if (el.tgCampanaFrecuencia) el.tgCampanaFrecuencia.value = '60';
      if (el.tgCampanaEstado) el.tgCampanaEstado.value = 'activa';
      if (el.tgCampanaAutoReformular) el.tgCampanaAutoReformular.checked = true;
      if (el.tgCampanaAutoPublicar) el.tgCampanaAutoPublicar.checked = false;
    }

    abrirModal('modal-campana-tg');
  }

  async function guardarCampanaTg(e) {
    e.preventDefault();

    const id = el.tgCampanaId ? el.tgCampanaId.value : '';
    const urlFeedNorm = normalizarFuenteTelegramModal(el.tgCampanaFeed ? el.tgCampanaFeed.value : '');
    const payload = {
      nombre: el.tgCampanaNombre ? el.tgCampanaNombre.value.trim() : '',
      url_feed: urlFeedNorm,
      categoria_id: el.tgCampanaCategoria ? parseInt(el.tgCampanaCategoria.value, 10) : parseInt(getDefaultEntretenimientoCatId() || '1', 10),
      limite_por_ejecucion: el.tgCampanaLimite ? parseInt(el.tgCampanaLimite.value, 10) : 3,
      frecuencia_minutos: el.tgCampanaFrecuencia ? parseInt(el.tgCampanaFrecuencia.value, 10) : 60,
      estado: el.tgCampanaEstado ? el.tgCampanaEstado.value : 'activa',
      auto_reformular: el.tgCampanaAutoReformular && el.tgCampanaAutoReformular.checked ? 1 : 0,
      auto_publicar: el.tgCampanaAutoPublicar && el.tgCampanaAutoPublicar.checked ? 1 : 0
    };

    if (!payload.nombre || !payload.url_feed) {
      alert('Por favor completa el nombre de la campaña y el canal o bot de Telegram.');
      return;
    }

    if (!esFuenteTelegramAdmin(payload.url_feed)) {
      alert('Ingresa un canal válido (@canal o https://t.me/s/...) o un Bot (bot:TOKEN).');
      return;
    }

    const method = id ? 'PUT' : 'POST';
    const endpoint = id ? `/api/admin/campanas/${id}` : '/api/admin/campanas';

    try {
      const res = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (res.ok) {
        cerrarModal('modal-campana-tg');
        mostrarStatusTelegram(
          'success',
          id
            ? `Campaña <strong>${escapeHtmlAdmin(payload.nombre)}</strong> modificada correctamente.`
            : `Campaña <strong>${escapeHtmlAdmin(payload.nombre)}</strong> creada correctamente.`
        );
        fetchTelegramCampanas();
      } else {
        alert(data.error || 'Error al guardar la campaña.');
      }
    } catch (err) {
      console.error(err);
      alert('Error al conectar con el servidor.');
    }
  }

  function enmascararFuenteTelegram(urlFeed) {
    const str = String(urlFeed || '').trim();
    if (/^(?:bot:\s*)?\d{5,15}:[A-Za-z0-9_-]{20,}$/i.test(str)) {
      const clean = str.replace(/^bot:\s*/i, '');
      const parts = clean.split(':');
      return `Bot #${parts[0]} (${parts[1].slice(0, 4)}••••${parts[1].slice(-4)})`;
    }
    return str;
  }

  async function fetchTelegramCampanas() {
    if (!el.tgCampanasTableBody) return;
    try {
      const res = await fetch('/api/admin/campanas?_t=' + Date.now());
      const campanas = await res.json();
      const tgCampanas = Array.isArray(campanas) ? campanas.filter((c) => esFuenteTelegramAdmin(c.url_feed)) : [];

      if (tgCampanas.length === 0) {
        el.tgCampanasTableBody.innerHTML =
          '<tr><td colspan="9" style="text-align:center; color:var(--text-muted);">No hay campañas de Telegram configuradas. Hacé clic en "Agregar Nueva Campaña".</td></tr>';
        return;
      }

      el.tgCampanasTableBody.innerHTML = '';
      tgCampanas.forEach((c) => {
        const tr = document.createElement('tr');
        const isActiva = c.estado === 'activa';
        const badgeState = isActiva ? 'badge-active' : 'badge-paused';
        const labelState = isActiva ? 'Activa' : 'Pausada';

        const pubMode = c.auto_publicar == 1 ? 'badge-published' : 'badge-draft';
        const pubLabel = c.auto_publicar == 1 ? 'Publicado' : 'Borrador';

        const reformularLabel =
          c.auto_reformular == 1
            ? '<span style="color:var(--color-success); font-weight:700"><i class="fa-solid fa-check"></i> Activo</span>'
            : '<span style="color:var(--text-muted)">No</span>';

        const freqMins = parseInt(c.frecuencia_minutos, 10) || 60;
        const frecuenciaTexto =
          freqMins >= 60 ? `Cada ${Math.floor(freqMins / 60)} hora(s)` : `Cada ${freqMins} minutos`;

        const fecha = c.ultima_ejecucion
          ? new Date(c.ultima_ejecucion).toLocaleDateString('es-AR', { hour: '2-digit', minute: '2-digit' })
          : 'Nunca';

        const fuenteDisplay = enmascararFuenteTelegram(c.url_feed);

        tr.innerHTML = `
          <td style="font-weight:600">${escapeHtmlAdmin(c.nombre)}</td>
          <td style="font-size:0.75rem; color:var(--text-muted); max-width:200px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap" title="${escapeHtmlAdmin(fuenteDisplay)}">
            ${escapeHtmlAdmin(fuenteDisplay)}
          </td>
          <td>${escapeHtmlAdmin(c.categoria_nombre || 'Entretenimiento y Curiosidades')}</td>
          <td><span class="badge ${pubMode}">${pubLabel}</span></td>
          <td>${escapeHtmlAdmin(frecuenciaTexto)}</td>
          <td style="text-align:center">${reformularLabel}</td>
          <td>${escapeHtmlAdmin(fecha)}</td>
          <td><span class="badge ${badgeState}">${labelState}</span></td>
          <td>
            <div style="display:flex; gap:6px;">
              <button type="button" class="btn btn-success btn-ejecutar" title="Ejecutar Importación Ahora" style="padding:4px 8px; font-size:0.75rem;">
                <i class="fa-solid fa-play"></i>
              </button>
              <button type="button" class="btn btn-outline btn-toggle-estado" title="${isActiva ? 'Pausar campaña' : 'Reactivar campaña'}" style="padding:4px 8px; font-size:0.75rem;">
                <i class="fa-solid ${isActiva ? 'fa-pause' : 'fa-play-circle'}"></i>
              </button>
              <button type="button" class="btn btn-outline btn-editar" title="Editar Campaña" style="padding:4px 8px; font-size:0.75rem;">
                <i class="fa-regular fa-pen-to-square"></i>
              </button>
              <button type="button" class="btn btn-danger btn-eliminar" title="Eliminar Campaña" style="padding:4px 8px; font-size:0.75rem;">
                <i class="fa-regular fa-trash-can"></i>
              </button>
            </div>
          </td>
        `;

        const btnEjecutar = tr.querySelector('.btn-ejecutar');
        btnEjecutar.addEventListener('click', async () => {
          const originalHtml = btnEjecutar.innerHTML;
          btnEjecutar.disabled = true;
          btnEjecutar.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
          mostrarStatusTelegram('info', `<i class="fa-solid fa-spinner fa-spin"></i> Ejecutando campaña "${escapeHtmlAdmin(c.nombre)}" (filtro Apto Todo Público, sin links, portada HD)...`);
          try {
            const r = await fetch(`/api/admin/campanas/${c.id}/ejecutar`, { method: 'POST' });
            const rawText = (await r.text()).trim();
            const parsed = JSON.parse(rawText);
            if (!r.ok || parsed.error) {
              throw new Error(parsed.error || 'No se pudo ejecutar la campaña.');
            }
            const resObj = parsed.resultado || {};
            const importados = resObj.importados !== undefined ? resObj.importados : 0;
            const omitidos = resObj.omitidos !== undefined ? resObj.omitidos : 0;
            const rechazados = resObj.rechazados !== undefined ? resObj.rechazados : 0;
            mostrarStatusTelegram(
              'success',
              `Campaña <strong>${escapeHtmlAdmin(c.nombre)}</strong> completada: <strong>${importados}</strong> videos importados, ${omitidos} ya existentes, ${rechazados} bloqueados por filtro de seguridad.`
            );
            fetchTelegramCampanas();
          } catch (err) {
            mostrarStatusTelegram('error', `Error al ejecutar campaña "${escapeHtmlAdmin(c.nombre)}": ${escapeHtmlAdmin(err.message)}`);
          } finally {
            btnEjecutar.disabled = false;
            btnEjecutar.innerHTML = originalHtml;
          }
        });

        tr.querySelector('.btn-toggle-estado').addEventListener('click', async () => {
          const nuevoEstado = isActiva ? 'pausada' : 'activa';
          try {
            const r = await fetch(`/api/admin/campanas/${c.id}`, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ ...c, estado: nuevoEstado })
            });
            if (r.ok) fetchTelegramCampanas();
          } catch (e) {
            console.error(e);
          }
        });

        tr.querySelector('.btn-editar').addEventListener('click', () => abrirModalCampanaTg(c));

        tr.querySelector('.btn-eliminar').addEventListener('click', async () => {
          if (!confirm(`¿Seguro que deseas eliminar la campaña "${c.nombre}"?`)) return;
          try {
            const r = await fetch(`/api/admin/campanas/${c.id}`, { method: 'DELETE' });
            if (r.ok) {
              mostrarStatusTelegram('success', `Campaña <strong>${escapeHtmlAdmin(c.nombre)}</strong> eliminada correctamente.`);
              fetchTelegramCampanas();
            } else {
              alert('Error al eliminar la campaña.');
            }
          } catch (e) {
            console.error(e);
          }
        });

        el.tgCampanasTableBody.appendChild(tr);
      });
    } catch (e) {
      el.tgCampanasTableBody.innerHTML =
        '<tr><td colspan="9" style="text-align:center; color:var(--color-danger);">Error al cargar campañas de Telegram.</td></tr>';
    }
  }

  function setupTelegramEventListeners() {
    if (el.btnNuevaCampanaTg) {
      el.btnNuevaCampanaTg.addEventListener('click', () => abrirModalCampanaTg());
    }
    if (el.formCampanaTg) {
      el.formCampanaTg.addEventListener('submit', guardarCampanaTg);
    }
    if (el.tgModalQuickChannels) {
      el.tgModalQuickChannels.addEventListener('click', (e) => {
        const btn = e.target.closest('.tg-modal-quick-btn');
        if (btn && el.tgCampanaFeed) {
          el.tgCampanaFeed.value = btn.dataset.channel || '';
          if (el.tgCampanaNombre && !el.tgCampanaNombre.value.trim()) {
            el.tgCampanaNombre.value = btn.dataset.name || btn.dataset.channel || '';
          }
        }
      });
    }
    if (el.tgQuickChannels) {
      el.tgQuickChannels.addEventListener('click', (e) => {
        const btn = e.target.closest('.tg-quick-btn');
        if (btn && el.tgChannelInput) {
          el.tgChannelInput.value = btn.dataset.channel || '';
        }
      });
    }
    if (el.btnTgToggleToken && el.tgBotToken) {
      el.btnTgToggleToken.addEventListener('click', () => {
        el.tgBotToken.type = el.tgBotToken.type === 'password' ? 'text' : 'password';
      });
    }
    if (el.btnTgPreview) {
      el.btnTgPreview.addEventListener('click', () => scrapearTelegramPreview());
    }
    if (el.tgVideoSelector) {
      el.tgVideoSelector.addEventListener('change', (e) => {
        const idx = parseInt(e.target.value, 10);
        if (!isNaN(idx)) {
          scrapearTelegramPreview(idx);
        }
      });
    }
    if (el.btnTgPublicar) {
      el.btnTgPublicar.addEventListener('click', publicarNoticiaDesdeTelegram);
    }
    if (el.btnTgImportarLote) {
      el.btnTgImportarLote.addEventListener('click', importarLoteDesdeTelegram);
    }
  }

  function setupAuthListeners() {
    const loginForm = document.getElementById('form-admin-login');
    const loginErr = document.getElementById('admin-login-error');
    const loginOverlay = document.getElementById('admin-login-overlay');
    const loginPass = document.getElementById('admin-login-password');
    const toggleLoginBtn = document.getElementById('btn-toggle-login-pass');
    const menuPassword = document.getElementById('menu-password');
    const quickPassword = document.getElementById('btn-quick-password');
    const menuLogout = document.getElementById('menu-logout');
    const passForm = document.getElementById('form-cambiar-password');
    const passMsg = document.getElementById('pass-change-msg');

    if (toggleLoginBtn && loginPass) {
      toggleLoginBtn.addEventListener('click', () => {
        loginPass.type = loginPass.type === 'password' ? 'text' : 'password';
      });
    }

    if (loginForm) {
      loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (loginErr) loginErr.style.display = 'none';
        const btn = document.getElementById('btn-admin-login-submit');
        if (btn) btn.disabled = true;
        try {
          const res = await nativeFetch('/api/admin/login', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ password: loginPass ? loginPass.value : '' })
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(data.error || 'Contraseña incorrecta.');
          }
          if (data.token) {
            sessionStorage.setItem(ADMIN_TOKEN_KEY, data.token);
          }
          if (loginOverlay) loginOverlay.style.display = 'none';
          const waiters = loginResolvers.splice(0, loginResolvers.length);
          waiters.forEach((fn) => fn(true));
        } catch (err) {
          if (loginErr) {
            loginErr.textContent = err.message || 'Error al iniciar sesión.';
            loginErr.style.display = 'block';
          }
        } finally {
          if (btn) btn.disabled = false;
        }
      });
    }

    const abrirModalPassword = (e) => {
      if (e) e.preventDefault();
      if (passForm) passForm.reset();
      if (passMsg) passMsg.style.display = 'none';
      abrirModal('modal-cambiar-password');
    };
    if (menuPassword) menuPassword.addEventListener('click', abrirModalPassword);
    if (quickPassword) quickPassword.addEventListener('click', abrirModalPassword);

    if (passForm) {
      passForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const actual = document.getElementById('pass-actual').value;
        const nueva = document.getElementById('pass-nueva').value;
        const confirmar = document.getElementById('pass-confirmar').value;

        const mostrarPassMsg = (ok, texto) => {
          if (!passMsg) return;
          passMsg.style.display = 'block';
          passMsg.style.background = ok ? '#f0fdf4' : '#fef2f2';
          passMsg.style.color = ok ? '#166534' : '#b91c1c';
          passMsg.style.border = ok ? '1px solid #bbf7d0' : '1px solid #fecaca';
          passMsg.textContent = texto;
        };

        if (nueva !== confirmar) {
          mostrarPassMsg(false, 'Las nuevas contraseñas no coinciden.');
          return;
        }
        if (nueva.length < 6) {
          mostrarPassMsg(false, 'La nueva contraseña debe tener al menos 6 caracteres.');
          return;
        }

        try {
          const res = await fetch('/api/admin/cambiar-password', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ currentPassword: actual, newPassword: nueva })
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            mostrarPassMsg(false, data.error || 'No se pudo cambiar la contraseña.');
            return;
          }
          if (data.token) sessionStorage.setItem(ADMIN_TOKEN_KEY, data.token);
          mostrarPassMsg(true, data.message || 'Contraseña actualizada correctamente.');
          setTimeout(() => cerrarModal('modal-cambiar-password'), 900);
        } catch (err) {
          mostrarPassMsg(false, 'Error de conexión.');
        }
      });
    }

    if (menuLogout) {
      menuLogout.addEventListener('click', async (e) => {
        e.preventDefault();
        try {
          await fetch('/api/admin/logout', { method: 'POST' });
        } catch (err) {}
        sessionStorage.removeItem(ADMIN_TOKEN_KEY);
        mostrarLoginAdminOverlay();
      });
    }
  }

  setupTelegramEventListeners();

  // Ejecutar inicialización
  init();
});

// Funciones globales de apertura y cierre de modales
function abrirModal(id) {
  document.getElementById(id).classList.add('active');
}

function cerrarModal(id) {
  document.getElementById(id).classList.remove('active');
}
