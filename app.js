// App Logic - Uses (db, auth, JOBS_COLLECTION) globals

// State
let jobs = [];
let currentUser = null; // Local copy for app logic
let editingJobId = null; // Track which job is being edited
const TIPOS = ["ROUBO/FURTO", "AP INDÉBITA", "VERIFICAÇÃO", "ALARME", "ANTENA", "APOIO", "VARREDURA"];

// DOM Elements
const entryForm = document.getElementById('entry-form');
const tipoChipsContainer = document.getElementById('tipo-chips');
const tipoInput = document.getElementById('tipo_acionamento');
const themeToggle = document.getElementById('theme-toggle');
const jobsListEl = document.getElementById('jobs-list');
const historyListEl = document.getElementById('history-list');
const badgeCount = document.getElementById('badge-count');
const loginModal = document.getElementById('login-modal');
const appContainer = document.getElementById('app');
const userDisplay = document.getElementById('user-display');

// Init
document.addEventListener('DOMContentLoaded', () => {
    // Force Persistence LOCAL
    auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL)
        .then(() => {
            console.log("Auth Persistence set to LOCAL");
        })
        .catch((error) => {
            console.error("Error setting persistence", error);
        });

    initTheme();
    setupForm();
    renderChips();
    setupNav();
    resetFormTime();
    setupEditListeners();
    setupPaymentToggle(); // Init Payment Toggle

    // Global Auth Listener
    auth.onAuthStateChanged((user) => {
        if (user) {
            currentUser = user;
            console.log("App: Usuario logado:", user.email);
            if (loginModal) loginModal.style.display = 'none';
            if (appContainer) appContainer.classList.remove('blurred');
            updateUserHeader(user);
            setupRealtimeListener(user);
            loadSettings(user); // Load Settings on Login
        } else {
            currentUser = null;
            console.log("App: Usuario deslogado");
            if (loginModal) loginModal.style.display = 'flex';
            if (appContainer) appContainer.classList.add('blurred');
            if (jobsListEl) jobsListEl.innerHTML = '';
            if (historyListEl) historyListEl.innerHTML = '';
        }
    });

    // Force Uppercase on Placa
    const placaInput = document.getElementById('placa');
    if (placaInput) {
        placaInput.addEventListener('input', (e) => {
            e.target.value = e.target.value.toUpperCase();
        });
    }

    const searchHistoryInput = document.getElementById('search-history-placa');
    if (searchHistoryInput) {
        searchHistoryInput.addEventListener('input', (e) => {
            e.target.value = e.target.value.toUpperCase();
            selectedJobs.clear();
            renderHistory();
        });
    }


    const historyStatusChips = document.querySelectorAll('#history-status-chips .chip');
    if (historyStatusChips.length > 0) {
        historyStatusChips.forEach(chip => {
            chip.addEventListener('click', () => {
                historyStatusChips.forEach(c => c.classList.remove('active'));
                chip.classList.add('active');
                selectedJobs.clear();
                renderHistory();
            });
        });
    }

    const filterEmpresaInput = document.getElementById('filter-history-empresa');
    if (filterEmpresaInput) {
        filterEmpresaInput.addEventListener('change', () => {
            selectedJobs.clear();
            renderHistory();
        });
    }

    const filterMonthInput = document.getElementById('filter-history-month');
    if (filterMonthInput) {
        filterMonthInput.addEventListener('change', () => {
            selectedJobs.clear();
            renderHistory();
        });
    }

    document.getElementById('btn-back-home')?.addEventListener('click', () => {
        document.querySelector('[data-target="form-view"]').click();
    });

    // Logout Handler
    document.getElementById('btn-logout')?.addEventListener('click', () => {
        if (confirm("Deseja realmente sair?")) {
            auth.signOut().then(() => window.location.reload());
        }
    });

    // PWA Install Logic
    let deferredPrompt;
    const installBtn = document.getElementById('btn-install-app');

    window.addEventListener('beforeinstallprompt', (e) => {
        // Prevent Chrome 67 and earlier from automatically showing the prompt
        e.preventDefault();
        // Stash the event so it can be triggered later.
        deferredPrompt = e;
        // Update UI to notify the user they can add to home screen
        if (installBtn) {
            installBtn.style.display = 'block';

            installBtn.addEventListener('click', () => {
                // hide our user interface that shows our A2HS button
                installBtn.style.display = 'none';
                // Show the prompt
                deferredPrompt.prompt();
                // Wait for the user to respond to the prompt
                deferredPrompt.userChoice.then((choiceResult) => {
                    if (choiceResult.outcome === 'accepted') {
                        console.log('User accepted the A2HS prompt');
                    } else {
                        console.log('User dismissed the A2HS prompt');
                    }
                    deferredPrompt = null;
                });
            });
        }
    });

    window.addEventListener('appinstalled', (evt) => {
        console.log('a2hs installed');
    });
});

let unsubscribe = null;

function setupRealtimeListener(user) {
    if (unsubscribe) unsubscribe();

    // Query using Globals
    // db.collection().where().orderBy().onSnapshot()

    unsubscribe = db.collection(JOBS_COLLECTION)
        .where("uid", "==", user.uid)
        // .orderBy("created_at", "desc") // Removed to avoid Index requirement
        .onSnapshot((snapshot) => {
            jobs = snapshot.docs.map(doc => {
                const data = doc.data();
                if (data.empresa) {
                    const cleanEmpresa = data.empresa.trim().toUpperCase();
                    if (data.empresa !== cleanEmpresa) {
                        db.collection(JOBS_COLLECTION).doc(doc.id).update({ empresa: cleanEmpresa });
                        data.empresa = cleanEmpresa;
                    }
                }
                return {
                    id: doc.id,
                    ...data
                };
            });

            // Client-side Sort
            jobs.sort((a, b) => {
                const dateA = a.created_at ? new Date(a.created_at).getTime() : 0;
                const dateB = b.created_at ? new Date(b.created_at).getTime() : 0;
                return (dateB || 0) - (dateA || 0); // Descending
            });

            updateCounter();
            renderActiveJobs();
            renderHistory();
            renderTrash();
            syncMissingCompaniesFromJobs();

            // Diagnostic
            if (historyListEl && jobs.length > 0) {
                const debugDiv = document.createElement('div');
                debugDiv.style = "padding: 5px; font-size: 10px; color: gray; text-align: center; border-top: 1px solid var(--border); margin-top: 10px;";
                debugDiv.innerText = `[Debug Sync] Total: ${jobs.length} | Ativos: ${jobs.filter(j => j.status === 'ATIVO').length} | Finalizados: ${jobs.filter(j => j.status === 'FINALIZADO' || j.status === 'CANCELADO').length}`;
                historyListEl.appendChild(debugDiv);
            }

            console.log("Data synced!", jobs.length);
        }, (error) => { // Catch errors visibly
            console.error("Error getting documents: ", error);
            if (jobsListEl) jobsListEl.innerHTML = `<p style="color:red; text-align:center; padding:20px;">Erro ao buscar dados: ${error.message}</p>`;
            if (historyListEl) historyListEl.innerHTML = `<p style="color:red; text-align:center; padding:20px;">Erro no Banco de Dados: ${error.message}</p>`;
        });
}

function updateUserHeader(user) {
    if (!userDisplay) return;
    const name = user.displayName || user.email.split('@')[0];
    userDisplay.innerHTML = `
        <div style="display:flex; align-items:center; gap:10px;">
            <div style="text-align:right;">
                <p style="font-size:0.75rem; color:var(--text-muted); font-weight:600;">OPERADOR</p>
                <p style="font-size:0.9rem; font-weight:700;">${name}</p>
            </div>
            <button id="btn-logout-header" class="icon-btn" style="width:36px; height:36px; border-color:var(--danger); color:var(--danger);">
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>
            </button>
        </div>
    `;
    document.getElementById('btn-logout-header').addEventListener('click', () => {
        if (confirm("Sair do sistema?")) auth.signOut().then(() => window.location.reload());
    });
}

function initTheme() {
    const isDark = localStorage.getItem('theme') === 'dark' ||
        (!localStorage.getItem('theme') && window.matchMedia('(prefers-color-scheme: dark)').matches);
    if (isDark) document.body.setAttribute('data-theme', 'dark');

    themeToggle.addEventListener('click', () => {
        const current = document.body.getAttribute('data-theme');
        const newTheme = current === 'dark' ? 'light' : 'dark';
        document.body.setAttribute('data-theme', newTheme);
        localStorage.setItem('theme', newTheme);
    });
}

function getLocalDateString(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function parseLocalDateTime(dateStr, timeStr) {
    if (!dateStr || !timeStr) return null;
    const dateParts = String(dateStr).split('-').map(Number);
    const timeParts = String(timeStr).split(':').map(Number);
    if (dateParts.length < 3 || timeParts.length < 2) return null;
    const [y, m, d] = dateParts;
    const [hh, mm] = timeParts;
    if ([y, m, d, hh, mm].some(n => isNaN(n))) return null;
    return new Date(y, m - 1, d, hh, mm, 0, 0);
}

function resetFormTime() {
    const now = new Date();
    document.getElementById('data_inicio').value = getLocalDateString(now);
    document.getElementById('hora_inicio').value = now.toTimeString().slice(0, 5);
}

function renderChips() {
    tipoChipsContainer.innerHTML = '';
    TIPOS.forEach(tipo => {
        const chip = document.createElement('div');
        chip.className = `chip ${tipo === tipoInput.value ? 'active' : ''}`;
        chip.textContent = tipo;
        chip.onclick = () => {
            document.querySelectorAll('.chip').forEach(c => c.classList.remove('active'));
            chip.classList.add('active');
            tipoInput.value = tipo;
            updateEditPreview(); // Trigger preview update
        };
        tipoChipsContainer.appendChild(chip);
    });
}

// Pricing Logic
let pricingConfig = {}; // Will be loaded from Firestore
let userProfile = {}; // For PIX key and other profile data
let settingsLoaded = false;
let profileLoaded = false;
let pendingRemovedCompanies = new Set();

// User Defined Defaults
const STANDARD_DEFAULTS = {
    "ROUBO/FURTO": 150,
    "AP INDÉBITA": 200,
    "VERIFICAÇÃO": 100,
    "ALARME": 50,
    "ANTENA": 100,
    "APOIO": 150,
    "VARREDURA": 200,
    "default": 150,
    "vencimento": "SEXTA",
    "vencimento_dias": 0,
    "extra_km": 1.00,
    "extra_hour": 30.00
};

function createDefaultCompanyConfig() {
    return { ...STANDARD_DEFAULTS };
}

function normalizeVencimento(config) {
    if (!config || !config.vencimento || config.vencimento === 'SEXTA') {
        return { mode: 'SEXTA', dias: 0 };
    }
    if (config.vencimento === 'NO_DIA') {
        return { mode: 'NO_DIA', dias: 0 };
    }
    if (config.vencimento === '30DIAS') {
        return { mode: 'DIAS', dias: 30 };
    }
    if (config.vencimento === 'DIAS') {
        const parsed = parseInt(config.vencimento_dias, 10);
        return { mode: 'DIAS', dias: isNaN(parsed) || parsed < 0 ? 0 : parsed };
    }
    const matchNum = String(config.vencimento).match(/\d+/);
    if (matchNum) {
        return { mode: 'DIAS', dias: parseInt(matchNum[0], 10) };
    }
    return { mode: 'SEXTA', dias: 0 };
}

function computeDueDateForCompany(empresaName, baseDateStr) {
    const cleanName = (empresaName || '').trim().toUpperCase();
    const config = pricingConfig[cleanName] || {};
    const { mode, dias } = normalizeVencimento(config);

    let d;
    if (baseDateStr && typeof baseDateStr === 'string' && baseDateStr.includes('-')) {
        const parts = baseDateStr.split('-').map(Number);
        if (parts.length >= 3 && !parts.some(isNaN)) {
            d = new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0, 0);
        }
    }
    if (!d) {
        const now = new Date();
        d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0);
    }

    if (mode === 'SEXTA') {
        const dayOfWeek = d.getDay();
        // 0=Sun, 1=Mon, 2=Tue, 3=Wed, 4=Thu, 5=Fri, 6=Sat
        const diff = (5 - dayOfWeek + 7) % 7;
        d.setDate(d.getDate() + (diff === 0 ? 7 : diff));
    } else if (mode === 'NO_DIA') {
        // Vence no mesmo dia (+0 dias)
    } else if (mode === 'DIAS') {
        d.setDate(d.getDate() + dias);
    }

    return getLocalDateString(d);
}

// Initial Companies with Standard Defaults
const DEFAULT_PRICING = {
    "RVS": { ...STANDARD_DEFAULTS, "ROUBO/FURTO": 200, "VERIFICAÇÃO": 100 }
};

function loadSettings(user) {
    settingsLoaded = false;
    profileLoaded = false;
    pendingRemovedCompanies.clear();

    db.collection('users').doc(user.uid).collection('settings').doc('pricing').get()
        .then((doc) => {
            if (doc.exists) {
                let rawConfig = doc.data() || {};
                pricingConfig = {};
                let hasChanges = false;
                for (let key in rawConfig) {
                    if (!Object.prototype.hasOwnProperty.call(rawConfig, key)) continue;
                    let cleanKey = key.trim().toUpperCase();
                    if (!cleanKey) continue;
                    if (key !== cleanKey) hasChanges = true;
                    if (pricingConfig[cleanKey]) {
                        // Prefer already-normalized key values while keeping any missing fields
                        pricingConfig[cleanKey] = key === cleanKey
                            ? { ...pricingConfig[cleanKey], ...rawConfig[key] }
                            : { ...rawConfig[key], ...pricingConfig[cleanKey] };
                    } else {
                        pricingConfig[cleanKey] = rawConfig[key];
                    }
                }
                if (hasChanges && Object.keys(pricingConfig).length > 0) {
                    db.collection('users').doc(user.uid).collection('settings').doc('pricing').set(pricingConfig);
                }
                console.log("Settings loaded", pricingConfig);
            } else {
                pricingConfig = JSON.parse(JSON.stringify(DEFAULT_PRICING));
                console.log("Using default settings");
            }
            settingsLoaded = true;
            renderSettings();
            renderCompanyOptions(); // Update datalist
            syncMissingCompaniesFromJobs();
        }).catch((error) => {
            console.error("Error loading settings:", error);
            // Keep settingsLoaded = false so we never overwrite cloud data on error
            if (Object.keys(pricingConfig).length === 0) {
                pricingConfig = JSON.parse(JSON.stringify(DEFAULT_PRICING));
            }
            renderSettings();
            renderCompanyOptions();
        });

    db.collection('users').doc(user.uid).collection('settings').doc('profile').get()
        .then((doc) => {
            if (doc.exists) {
                userProfile = doc.data() || {};
                const pixInput = document.getElementById('settings-pix-key');
                if (pixInput && userProfile.pix_key) pixInput.value = userProfile.pix_key;
            } else {
                userProfile = {};
            }
            profileLoaded = true;
            syncMissingCompaniesFromJobs();
        }).catch((error) => {
            console.error("Error loading profile:", error);
        });
}

async function ensureCompanyInSettings(empresaName) {
    const cleanName = (empresaName || '').trim().toUpperCase();
    if (!cleanName || !currentUser || !settingsLoaded) return;

    // If user explicitly uses this company again, remove it from ignored/removed list
    pendingRemovedCompanies.delete(cleanName);
    if (Array.isArray(userProfile.removed_companies) && userProfile.removed_companies.includes(cleanName)) {
        userProfile.removed_companies = userProfile.removed_companies.filter(c => c !== cleanName);
        try {
            await db.collection('users').doc(currentUser.uid).collection('settings').doc('profile').set(
                { removed_companies: userProfile.removed_companies },
                { merge: true }
            );
        } catch (err) {
            console.error("Error updating removed_companies:", err);
        }
    }

    if (pricingConfig[cleanName]) return;

    const newCompanyCfg = createDefaultCompanyConfig();
    pricingConfig[cleanName] = newCompanyCfg;

    try {
        // Safe merge: only adds the new company key without touching existing data
        await db.collection('users').doc(currentUser.uid).collection('settings').doc('pricing').set(
            { [cleanName]: newCompanyCfg },
            { merge: true }
        );
        console.log("Empresa adicionada automaticamente em Ajustes:", cleanName);
    } catch (err) {
        console.error("Erro ao adicionar empresa em Ajustes:", err);
    }

    renderSettings();
    renderCompanyOptions();
}

let isSyncingMissingCompanies = false;
async function syncMissingCompaniesFromJobs() {
    if (!currentUser || !settingsLoaded || !profileLoaded || isSyncingMissingCompanies) return;
    if (!Array.isArray(jobs) || jobs.length === 0) return;

    const removedSet = new Set([
        ...(Array.isArray(userProfile.removed_companies) ? userProfile.removed_companies : []),
        ...Array.from(pendingRemovedCompanies)
    ]);

    const missingPatch = {};
    jobs.forEach(job => {
        if (job.status === 'EXCLUIDO') return;
        const cleanName = (job.empresa || '').trim().toUpperCase();
        if (!cleanName) return;
        if (!pricingConfig[cleanName] && !removedSet.has(cleanName) && !missingPatch[cleanName]) {
            missingPatch[cleanName] = createDefaultCompanyConfig();
        }
    });

    const missingNames = Object.keys(missingPatch);
    if (missingNames.length === 0) return;

    isSyncingMissingCompanies = true;
    try {
        // Safe merge: preserves 100% of existing companies and custom prices
        await db.collection('users').doc(currentUser.uid).collection('settings').doc('pricing').set(
            missingPatch,
            { merge: true }
        );
        Object.assign(pricingConfig, missingPatch);
        renderSettings();
        renderCompanyOptions();
        console.log("Empresas sincronizadas para Ajustes:", missingNames);
    } catch (err) {
        console.error("Erro ao sincronizar empresas faltantes:", err);
    } finally {
        isSyncingMissingCompanies = false;
    }
}

function renderCompanyOptions() {
    const list = document.getElementById('empresas-list');
    if (!list) return;
    list.innerHTML = '';
    const companies = Object.keys(pricingConfig).sort();
    companies.forEach(company => {
        const opt = document.createElement('option');
        opt.value = company;
        list.appendChild(opt);
    });
}

window.promptAddCompany = function () {
    const name = prompt("Nome da Nova Empresa:");
    if (name && name.trim().length > 0) {
        addCompany(name.trim().toUpperCase());
    }
}

async function addCompany(name) {
    const cleanName = (name || '').trim().toUpperCase();
    if (!cleanName) return;
    if (pricingConfig[cleanName]) {
        alert("Empresa já existe!");
        return;
    }
    // Init with Standard Defaults (including Friday due date)
    const newCfg = createDefaultCompanyConfig();
    pricingConfig[cleanName] = newCfg;
    pendingRemovedCompanies.delete(cleanName);

    if (currentUser && settingsLoaded) {
        try {
            await db.collection('users').doc(currentUser.uid).collection('settings').doc('pricing').set(
                { [cleanName]: newCfg },
                { merge: true }
            );
            if (Array.isArray(userProfile.removed_companies) && userProfile.removed_companies.includes(cleanName)) {
                userProfile.removed_companies = userProfile.removed_companies.filter(c => c !== cleanName);
                await db.collection('users').doc(currentUser.uid).collection('settings').doc('profile').set(
                    { removed_companies: userProfile.removed_companies },
                    { merge: true }
                );
            }
        } catch (err) {
            console.error("Erro ao salvar nova empresa:", err);
        }
    }

    renderSettings();
    renderCompanyOptions();
    // Scroll to bottom
    setTimeout(() => {
        const output = document.getElementById('pricing-forms');
        if (output && output.lastElementChild) output.lastElementChild.scrollIntoView({ behavior: "smooth" });
    }, 100);
}

window.deleteCompany = function (name) {
    if (confirm(`Tem certeza que deseja remover ${name}? (Clique em SALVAR CONFIGURAÇÕES para confirmar no banco)`)) {
        pendingRemovedCompanies.add(name);
        delete pricingConfig[name];
        renderSettings();
        renderCompanyOptions();
    }
}

window.saveSettings = function () {
    if (!currentUser) return;
    if (!settingsLoaded) {
        alert("As configurações ainda não terminaram de carregar. Aguarde um instante e tente novamente para evitar perda de dados.");
        return;
    }

    const btn = document.getElementById('btn-save-settings');
    const status = document.getElementById('settings-status');

    // Scrape Data from DOM to capture edits
    const container = document.getElementById('pricing-forms');
    const companyDivs = container.querySelectorAll('.company-card');

    const newConfig = {};

    companyDivs.forEach(div => {
        const company = (div.dataset.company || '').trim().toUpperCase();
        if (!company) return;
        newConfig[company] = {};

        // Default
        const defInput = div.querySelector('.company-default');
        if (defInput) newConfig[company]['default'] = parseFloat(defInput.value) || 0;

        // Vencimento
        const vencModeInput = div.querySelector('.company-vencimento-mode');
        const vencDiasInput = div.querySelector('.company-vencimento-dias');
        const vencMode = vencModeInput ? vencModeInput.value : 'SEXTA';
        newConfig[company]['vencimento'] = vencMode;
        if (vencMode === 'DIAS') {
            const parsedDias = parseInt(vencDiasInput ? vencDiasInput.value : '0', 10);
            newConfig[company]['vencimento_dias'] = isNaN(parsedDias) || parsedDias < 0 ? 0 : parsedDias;
        } else {
            newConfig[company]['vencimento_dias'] = 0;
        }

        // Extra Costs (KM / Hour)
        const kmInput = div.querySelector('.company-extra-km');
        const hourInput = div.querySelector('.company-extra-hour');

        if (kmInput) {
            const kmVal = parseFloat(kmInput.value);
            if (!isNaN(kmVal)) newConfig[company]['extra_km'] = kmVal;
        }
        if (hourInput) {
            const hrVal = parseFloat(hourInput.value);
            if (!isNaN(hrVal)) newConfig[company]['extra_hour'] = hrVal;
        }

        // Types
        div.querySelectorAll('.company-tipo-price').forEach(tInput => {
            const tipo = tInput.dataset.tipo;
            const val = parseFloat(tInput.value);
            if (tipo && !isNaN(val)) newConfig[company][tipo] = val;
        });

        // Preserve legacy RECUPERAÇÃO price if it existed, so old jobs keep their historical value
        if (pricingConfig[company] && pricingConfig[company]['RECUPERAÇÃO'] !== undefined) {
            newConfig[company]['RECUPERAÇÃO'] = pricingConfig[company]['RECUPERAÇÃO'];
        }
    });

    // Safety guard: never accidentally wipe all companies
    if (Object.keys(newConfig).length === 0 && Object.keys(pricingConfig).length > 0) {
        if (!confirm("⚠️ Atenção: Nenhuma empresa será salva. Deseja realmente salvar a lista vazia?")) {
            return;
        }
    }

    btn.disabled = true;
    btn.textContent = "Salvando...";

    const pixInput = document.getElementById('settings-pix-key');
    const pixKey = pixInput ? pixInput.value.trim() : '';

    // Merge removed companies so deleted ones don't auto-reappear from old jobs
    const updatedRemovedSet = new Set(Array.isArray(userProfile.removed_companies) ? userProfile.removed_companies : []);
    pendingRemovedCompanies.forEach(c => {
        if (!newConfig[c]) updatedRemovedSet.add(c);
    });
    Object.keys(newConfig).forEach(c => updatedRemovedSet.delete(c));
    const updatedRemoved = Array.from(updatedRemovedSet);

    const p1 = db.collection('users').doc(currentUser.uid).collection('settings').doc('pricing').set(newConfig);
    const p2 = db.collection('users').doc(currentUser.uid).collection('settings').doc('profile').set(
        { pix_key: pixKey, removed_companies: updatedRemoved },
        { merge: true }
    );

    Promise.all([p1, p2])
        .then(async () => {
            pricingConfig = newConfig;
            userProfile.pix_key = pixKey;
            userProfile.removed_companies = updatedRemoved;
            pendingRemovedCompanies.clear();
            status.textContent = "Atualizando histórico...";

            const updatePromises = [];
            for (const job of jobs) {
                if (job.status === 'FINALIZADO' || job.status === 'ATIVO') {
                    const tempJob = { ...job };
                    const newVal = calculateValue(tempJob).toFixed(2);

                    if (newVal !== job.valor_final || tempJob.custo_hora_extra !== job.custo_hora_extra || tempJob.custo_km_extra !== job.custo_km_extra) {
                        updatePromises.push(
                            db.collection(JOBS_COLLECTION).doc(job.id).update({
                                valor_final: newVal,
                                custo_hora_extra: tempJob.custo_hora_extra,
                                custo_km_extra: tempJob.custo_km_extra
                            })
                        );
                    }
                }
            }

            if (updatePromises.length > 0) {
                await Promise.all(updatePromises);
            }

            renderCompanyOptions(); // Update datalist with new set
            status.textContent = "Configurações e Histórico salvos!";
            status.style.color = "var(--success)";
            setTimeout(() => status.textContent = "", 3000);
        })
        .catch((err) => {
            console.error(err);
            status.textContent = "Erro ao salvar.";
            status.style.color = "var(--danger)";
        })
        .finally(() => {
            btn.disabled = false;
            btn.textContent = "💾 SALVAR CONFIGURAÇÕES";
        });
};

function renderSettings() {
    const container = document.getElementById('pricing-forms');
    if (!container) return;

    container.innerHTML = '';
    const companies = Object.keys(pricingConfig).sort();

    if (companies.length === 0) {
        container.innerHTML = '<p style="text-align:center; color:var(--text-muted)">Nenhuma empresa configurada.</p>';
    }

    companies.forEach(company => {
        const wrapper = document.createElement('div');
        wrapper.className = 'job-card company-card'; // Add identifier class
        wrapper.dataset.company = company;
        wrapper.style.marginBottom = '12px';
        wrapper.style.position = 'relative';

        const cfg = pricingConfig[company] || {};
        const currentDefault = cfg['default'] !== undefined ? cfg['default'] : 0;
        const { mode: vencMode, dias: vencDias } = normalizeVencimento(cfg);
        const currentExtraKm = cfg['extra_km'] !== undefined ? cfg['extra_km'] : 1.00;
        const currentExtraHour = cfg['extra_hour'] !== undefined ? cfg['extra_hour'] : 30.00;

        let html = `
        <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid var(--border); padding-bottom:8px; margin-bottom:12px;">
            <h4 style="margin:0; color:var(--primary);">${company}</h4>
            <button type="button" class="btn-secondary btn-delete-company" style="width:auto; margin-top:0; padding:4px 10px; font-size:0.8rem; color:var(--danger); border-color:var(--danger);">🗑️</button>
        </div>
        <div class="input-group" style="margin-bottom:8px;">
            <label>Regra de Vencimento</label>
            <select class="company-vencimento-mode">
                <option value="SEXTA" ${vencMode === 'SEXTA' ? 'selected' : ''}>Toda Sexta-feira (Padrão)</option>
                <option value="NO_DIA" ${vencMode === 'NO_DIA' ? 'selected' : ''}>Paga no dia (0 dias)</option>
                <option value="DIAS" ${vencMode === 'DIAS' ? 'selected' : ''}>Prazo em dias (ex: 15, 30, 45 dias)</option>
            </select>
        </div>
        <div class="input-group company-vencimento-dias-wrap" style="margin-bottom:8px; display:${vencMode === 'DIAS' ? 'block' : 'none'};">
            <label>Quantos dias para vencer?</label>
            <input type="number" class="company-vencimento-dias" min="0" max="365" value="${vencMode === 'DIAS' ? vencDias : 30}" placeholder="Ex: 45">
        </div>
        <div class="input-group" style="margin-bottom:8px;">
            <label>Valor Padrão (Base)</label>
            <input type="number" class="company-default" value="${currentDefault}" placeholder="0.00">
        </div>
        
        <div style="display:grid; grid-template-columns: 1fr 1fr; gap:8px; margin-bottom:12px; background:var(--bg-body); padding:8px; border-radius:6px; border:1px dashed var(--border);">
            <div class="input-group" style="margin-bottom:0;">
                <label style="font-size:0.75rem;">KM Extra (R$/km)</label>
                <input type="number" class="company-extra-km" value="${currentExtraKm}" step="0.10">
            </div>
             <div class="input-group" style="margin-bottom:0;">
                <label style="font-size:0.75rem;">Hora Extra (R$/h)</label>
                <input type="number" class="company-extra-hour" value="${currentExtraHour}" step="1.00">
            </div>
        </div>
        `;

        // Per Type inputs
        html += `<div style="display:grid; grid-template-columns: 1fr 1fr; gap:8px;">`;
        TIPOS.forEach(tipo => {
            const currentVal = cfg[tipo] !== undefined ? cfg[tipo] : (tipo === 'AP INDÉBITA' ? STANDARD_DEFAULTS['AP INDÉBITA'] : '');
            html += `
            <div class="input-group" style="margin-bottom:8px;">
                <label style="font-size:0.8rem;">${tipo}</label>
                <input type="number" class="company-tipo-price" data-tipo="${tipo}" value="${currentVal}" placeholder="Padrão">
            </div>`;
        });
        html += `</div>`;

        wrapper.innerHTML = html;

        // Attach safe event listeners
        const delBtn = wrapper.querySelector('.btn-delete-company');
        if (delBtn) {
            delBtn.addEventListener('click', () => window.deleteCompany(company));
        }

        const vencSelect = wrapper.querySelector('.company-vencimento-mode');
        const diasWrap = wrapper.querySelector('.company-vencimento-dias-wrap');
        if (vencSelect && diasWrap) {
            vencSelect.addEventListener('change', () => {
                diasWrap.style.display = vencSelect.value === 'DIAS' ? 'block' : 'none';
            });
        }

        container.appendChild(wrapper);
    });
}


function calculateDueDate() {
    const inputPrazo = document.getElementById('prazo_pagamento');
    const rPrazo = document.querySelector('input[name="pagamento"][value="PRAZO"]');
    if (rPrazo && rPrazo.checked && inputPrazo) {
        const empresaName = (document.getElementById('empresa')?.value || '').trim().toUpperCase();
        const dataInicio = document.getElementById('data_inicio')?.value || '';
        inputPrazo.value = computeDueDateForCompany(empresaName, dataInicio);
    }
}

function setupPaymentToggle() {
    const radios = document.getElementsByName('pagamento');
    const divPrazo = document.getElementById('div-prazo');
    const inputPrazo = document.getElementById('prazo_pagamento');

    radios.forEach(r => {
        r.addEventListener('change', () => {
            if (r.value === 'PRAZO') {
                divPrazo.style.display = 'block';
                calculateDueDate();
            } else {
                divPrazo.style.display = 'none';
                inputPrazo.value = '';
            }
        });
    });

    const recalcIfPrazo = () => {
        const rPrazo = document.querySelector('input[name="pagamento"][value="PRAZO"]');
        if (rPrazo && rPrazo.checked && divPrazo.style.display !== 'none') {
            calculateDueDate();
        }
    };

    const empresaInput = document.getElementById('empresa');
    if (empresaInput) {
        empresaInput.addEventListener('change', recalcIfPrazo);
        empresaInput.addEventListener('blur', recalcIfPrazo);
    }

    const dataInicioInput = document.getElementById('data_inicio');
    if (dataInicioInput) {
        dataInicioInput.addEventListener('change', recalcIfPrazo);
    }
}

function setupForm() {
    // Attempt load if already authenticated (mostly for reformats)
    if (currentUser && Object.keys(pricingConfig).length === 0) {
        loadSettings(currentUser);
    }

    entryForm.addEventListener('submit', async (e) => {
        e.preventDefault();

        if (!currentUser) {
            alert("Você precisa estar logado.");
            return;
        }

        const btn = document.getElementById('btn-submit-job');
        const originalText = btn.textContent;
        btn.disabled = true;
        btn.textContent = editingJobId ? "Atualizando..." : "Salvando...";

        try {
            // Common Data
            const jobData = {
                empresa: document.getElementById('empresa').value.trim().toUpperCase(),
                pagamento: document.querySelector('input[name="pagamento"]:checked').value,
                tipo: tipoInput.value,
                data_inicio: document.getElementById('data_inicio').value,
                hora_inicio: document.getElementById('hora_inicio').value,
                placa: document.getElementById('placa').value.toUpperCase(),
                modelo: document.getElementById('modelo').value,
                custos: parseFloat(document.getElementById('custos').value) || 0,
                km_inicial: parseFloat(document.getElementById('km_inicial').value) || null,
                obs: document.getElementById('obs').value,
                prazo_pagamento: document.getElementById('prazo_pagamento').value || null // Deadline
            };

            // Auto-register company into Ajustes (safe merge, never overwrites existing data)
            if (jobData.empresa) {
                await ensureCompanyInSettings(jobData.empresa);
            }

            // Auto-calculate due date for unpaid/prazo jobs using company rule (default: Friday)
            if (jobData.pagamento !== 'PAGO' && !jobData.prazo_pagamento) {
                jobData.prazo_pagamento = computeDueDateForCompany(jobData.empresa, jobData.data_inicio);
            }

            if (editingJobId) {
                // UPDATE LOGIC
                // Check if we need to update calculations (if it was finished)
                const dataFim = document.getElementById('data_fim').value;
                const horaFim = document.getElementById('hora_fim').value;
                const kmFinal = parseFloat(document.getElementById('km_final').value) || 0;

                if (dataFim && horaFim) {
                    // Recalculate
                    const start = parseLocalDateTime(jobData.data_inicio, jobData.hora_inicio);
                    const end = parseLocalDateTime(dataFim, horaFim);

                    let diffMs = (start && end) ? (end - start) : 0;
                    if (diffMs < 0) diffMs = 0; // Prevent negative
                    const diffHrs = diffMs / (1000 * 60 * 60);

                    jobData.data_fim = dataFim;
                    jobData.hora_fim = horaFim;
                    jobData.total_horas = diffHrs.toFixed(2);
                    jobData.km_rodado = kmFinal;

                    // Recalculate Financials
                    const tempJob = { ...jobData }; // Helper object
                    jobData.valor_final = calculateValue(tempJob).toFixed(2);
                    jobData.custo_hora_extra = tempJob.custo_hora_extra;
                    jobData.custo_km_extra = tempJob.custo_km_extra;
                }

                // Compat Update
                await db.collection(JOBS_COLLECTION).doc(editingJobId).update(jobData);
                // alert("Serviço atualizado com sucesso!"); // REMOVED
                window.cancelEdit();
                document.querySelector('[data-target="active-jobs-view"]').click();

            } else {
                // CREATE LOGIC
                jobData.uid = currentUser.uid;
                jobData.email = currentUser.email;
                jobData.status = 'ATIVO';
                jobData.created_at = new Date().toISOString();

                // Compat Add
                await db.collection(JOBS_COLLECTION).add(jobData);

                entryForm.reset();
                resetFormTime();
                renderChips();
                document.getElementById('custos').value = '';
                const divPrazo = document.getElementById('div-prazo');
                if (divPrazo) divPrazo.style.display = 'none';
                document.querySelector('[data-target="active-jobs-view"]').click();
            }

        } catch (error) {
            console.error("Error saving document: ", error);
            alert("Erro ao salvar: " + error.message);
        } finally {
            btn.disabled = false;
            // Only reset text if not editing (because cancelEdit handles reset)
            if (!editingJobId) btn.textContent = originalText;
        }
    });
}

function updateCounter() {
    const activeCount = jobs.filter(j => j.status === 'ATIVO').length;
    if (badgeCount) {
        badgeCount.textContent = activeCount;
        badgeCount.style.display = activeCount > 0 ? 'inline-block' : 'none';
    }
}

function renderActiveJobs() {
    jobsListEl.innerHTML = '';
    const activeJobs = jobs.filter(j => j.status === 'ATIVO');

    if (activeJobs.length === 0) {
        jobsListEl.innerHTML = '<div style="text-align:center; padding:40px; color:var(--text-muted);"><p>Nenhum serviço em andamento.</p></div>';
        return;
    }

    activeJobs.forEach(job => {
        try {
            const card = document.createElement('div');
            card.className = 'job-card';
            card.innerHTML = `
                <div class="job-header">
                    <span class="job-title">${job.empresa || 'Sem Empresa'}</span>
                    <span class="job-badge" style="background: var(--primary); color: white;">${job.tipo || ''}</span>
                </div>
                <div class="job-details">
                    <p><strong>Placa:</strong> ${job.placa || '---'} | ${job.modelo || '---'}</p>
                    <p><strong>Início:</strong> ${formatDate(job.data_inicio)} às ${job.hora_inicio || ''}</p>
                    ${job.obs ? `<p class="mt-2 text-sm italic opacity-75">"${job.obs}"</p>` : ''}
                    
                    <div style="margin-top:16px;">
                        <label style="font-size:0.8rem; font-weight:600; color:var(--text-muted); text-transform:uppercase;">
                            ${job.km_inicial ? `KM Final (Início: ${job.km_inicial})` : 'KM Total na Chegada'}
                        </label>
                        <input type="number" id="km-${job.id}" placeholder="${job.km_inicial ? 'Odômetro Chegada' : 'KM Rodados'}" style="margin-top:4px;" value="${job.km_rodado || ''}">
                    </div>
                </div>
                <div style="display:flex; gap:12px; margin-top:16px; flex-wrap:wrap;">
                    <button class="btn-primary" style="margin-top:0; flex:1; background:var(--text-muted); padding:10px;" onclick="window.editJob('${job.id}')">
                        ✏️
                    </button>
                    <button class="btn-primary" style="margin-top:0; flex:2; background:var(--success);" onclick="window.finishJob('${job.id}')">
                        FINALIZAR
                    </button>
                    <button class="btn-secondary" style="margin-top:0; width:auto; border-color:var(--danger); color:var(--danger);" onclick="window.deleteJob('${job.id}')">
                        🗑️
                    </button>
                </div>
            `;
            jobsListEl.appendChild(card);
        } catch (e) {
            console.error("Erro ao renderizar registro ativo", e);
        }
    });
}

function calculateValue(job) {
    if (job.status === 'CANCELADO') return 0;

    const empresa = (job.empresa || "").trim().toUpperCase();
    const tipo = (job.tipo || '').toUpperCase();
    const totalHoras = parseFloat(job.total_horas) || 0;
    const km = parseFloat(job.km_rodado) || 0;

    let basePrice = 0;
    let extraKmPrice = 1.00; // Legacy default
    let extraHourPrice = 30.00; // Legacy default

    // Dynamic Price Lookup
    if (pricingConfig && pricingConfig[empresa]) {
        // Base Price
        if (pricingConfig[empresa][tipo] !== undefined && pricingConfig[empresa][tipo] > 0) {
            basePrice = pricingConfig[empresa][tipo];
        } else if (tipo === 'AP INDÉBITA') {
            basePrice = STANDARD_DEFAULTS['AP INDÉBITA']; // R$ 200 padrão
        } else if (pricingConfig[empresa]['default']) {
            basePrice = pricingConfig[empresa]['default'];
        }

        // Extra Costs Config
        if (pricingConfig[empresa]['extra_km'] !== undefined) extraKmPrice = pricingConfig[empresa]['extra_km'];
        if (pricingConfig[empresa]['extra_hour'] !== undefined) extraHourPrice = pricingConfig[empresa]['extra_hour'];
    }

    // Fallback if no config or 0
    if (basePrice === 0) {
        basePrice = STANDARD_DEFAULTS[tipo] || 150.00; // Final default
    }

    let extraHourCost = 0;
    if (totalHoras > 3) {
        extraHourCost = (totalHoras - 3) * extraHourPrice;
    }

    let extraKmCost = 0;
    if (km > 50) {
        extraKmCost = (km - 50) * extraKmPrice;
    }

    job.custo_hora_extra = extraHourCost.toFixed(2);
    job.custo_km_extra = extraKmCost.toFixed(2);

    return Math.max(basePrice + extraHourCost + extraKmCost, basePrice + extraKmCost);
}

// Batch Selection State
let selectedJobs = new Set();

function renderHistory() {
    if (!historyListEl) return;

    historyListEl.innerHTML = '';
    const searchPlaca = (document.getElementById('search-history-placa')?.value || '').trim().toUpperCase();
    const filterStatus = document.querySelector('#history-status-chips .chip.active')?.dataset.status || 'TODOS';
    const filterEmpresaInput = document.getElementById('filter-history-empresa');
    const filterEmpresa = filterEmpresaInput?.value || '';
    const filterMonthInput = document.getElementById('filter-history-month');
    const filterMonth = filterMonthInput?.value || '';
    
    let finishedJobs = jobs.filter(j => j.status === 'FINALIZADO' || j.status === 'CANCELADO');

    // Populate Empresa Dropdown (always keep synced with current companies)
    const uniqueEmpresas = [...new Set(finishedJobs.map(j => (j.empresa || '').trim().toUpperCase()).filter(Boolean))].sort();
    if (filterEmpresaInput) {
        const existingValues = Array.from(filterEmpresaInput.options).slice(1).map(o => o.value);
        const needsUpdate = existingValues.length !== uniqueEmpresas.length || existingValues.some((v, idx) => v !== uniqueEmpresas[idx]);
        if (needsUpdate) {
            const currentSelection = filterEmpresaInput.value;
            filterEmpresaInput.innerHTML = '<option value="">Todas as Empresas</option>';
            uniqueEmpresas.forEach(emp => {
                const opt = document.createElement('option');
                opt.value = emp;
                opt.textContent = emp;
                filterEmpresaInput.appendChild(opt);
            });
            filterEmpresaInput.value = uniqueEmpresas.includes(currentSelection) ? currentSelection : '';
        }
    }

    const nowStr = getLocalDateString(new Date());
    let totalSum = 0;

    finishedJobs = finishedJobs.filter(job => {
        const isPaid = job.pagamento === 'PAGO';
        const isCancelled = job.status === 'CANCELADO';
        
        let isOverdue = false;
        if (job.prazo_pagamento && !isPaid && !isCancelled) {
            if (nowStr > job.prazo_pagamento) isOverdue = true;
        }
        
        // Cache these so we don't recalculate when sorting
        job._isOverdue = isOverdue;
        job._isPaid = isPaid;
        job._isCancelled = isCancelled;

        if (searchPlaca && !(job.placa || '').toUpperCase().includes(searchPlaca)) return false;
        if (filterEmpresa && (job.empresa || '').trim().toUpperCase() !== filterEmpresa) return false;
        if (filterMonth && job.data_inicio) {
            const [y, m] = filterMonth.split('-');
            const jobDate = job.data_inicio.split('-');
            if (jobDate[0] !== y || jobDate[1] !== m) return false;
        }

        let keep = true;
        if (filterStatus === 'PENDENTES') {
            keep = !isPaid && !isCancelled;
        } else if (filterStatus === 'ATRASADOS') {
            keep = isOverdue && !isCancelled;
        } else if (filterStatus === 'PAGOS') {
            keep = isPaid && !isCancelled;
        }

        if (keep && !isPaid && !isCancelled) {
            const valorServico = parseFloat(job.valor_final || 0);
            const custosExtras = parseFloat(job.custos || 0);
            totalSum += (valorServico + custosExtras);
        }

        return keep;
    });

    const summaryBox = document.getElementById('history-summary');
    const summaryTotal = document.getElementById('history-summary-total');
    if (summaryBox && summaryTotal) {
        if (filterStatus === 'PENDENTES' || filterStatus === 'ATRASADOS') {
            summaryBox.style.display = 'block';
            summaryTotal.textContent = `R$ ${totalSum.toFixed(2)}`;
        } else {
            summaryBox.style.display = 'none';
        }
    }

    if (finishedJobs.length === 0) {
        window.currentFilteredJobs = [];
        historyListEl.innerHTML = `<div style="text-align:center; padding:40px; color:var(--text-muted);"><p>Nenhum serviço encontrado para este filtro.</p></div>`;
        updateBulkActionBar();
        return;
    }

    // Sort: Overdue first, then by date desc
    finishedJobs.sort((a, b) => {
        if (a._isOverdue && !b._isOverdue) return -1;
        if (!a._isOverdue && b._isOverdue) return 1;

        // Default sort by date desc
        const defaultDateA = new Date(0).getTime();
        const dateA = (a.data_inicio && a.hora_inicio) ? new Date(a.data_inicio + 'T' + a.hora_inicio).getTime() : defaultDateA;
        const dateB = (b.data_inicio && b.hora_inicio) ? new Date(b.data_inicio + 'T' + b.hora_inicio).getTime() : defaultDateA;

        return (dateB || defaultDateA) - (dateA || defaultDateA);
    });

    window.currentFilteredJobs = finishedJobs;

    finishedJobs.forEach(job => {
        try {
            const isPaid = job._isPaid;
            const isCancelled = job._isCancelled;
            const isOverdue = job._isOverdue;

            // Check if selected
            const isSelected = selectedJobs.has(job.id);

            const valorServico = parseFloat(job.valor_final || 0);
            const custosExtras = parseFloat(job.custos || 0);
            const totalReceber = valorServico + custosExtras;
            const kmExtra = parseFloat(job.custo_km_extra || 0);

            const card = document.createElement('div');
            card.className = 'job-card';
            if (isCancelled) card.style.opacity = '0.75';

            // RED HIGHLIGHT FOR OVERDUE
            if (isOverdue) {
                card.style.border = "2px solid var(--danger)";
                card.style.backgroundColor = "rgba(255, 77, 77, 0.05)";
            }

            // Highlight if selected
            if (isSelected) {
                card.style.borderColor = "var(--primary)";
                card.style.backgroundColor = "rgba(0, 150, 255, 0.1)";
            }

            const msgButton = isOverdue ? `
                <button class="btn-primary" style="flex:1; background:var(--warning); color:black; padding:10px;" onclick="window.generateCollectionMessage('${job.id}')">
                    📲 COBRAR
                </button>` : '';

            card.innerHTML = `
                <div class="job-header" style="display:flex; align-items:center; gap:10px;">
                    <input type="checkbox" class="job-checkbox" ${isSelected ? 'checked' : ''} onchange="window.toggleSelection('${job.id}')" style="transform:scale(1.5); cursor:pointer;">
                    <div style="flex:1; display:flex; justify-content:space-between; align-items:center;">
                        <span class="job-title" style="color:var(--primary); font-size:1.25rem;">${job.empresa || ''}</span>
                        <span class="job-badge" style="background: ${isCancelled ? 'var(--text-muted)' : (isPaid ? 'var(--success)' : (isOverdue ? 'var(--danger)' : 'var(--warning)'))}; color: white">
                            ${isCancelled ? 'CANCELADO' : (isOverdue ? 'EM ATRASO' : job.pagamento)}
                        </span>
                    </div>
                </div>
                ${isOverdue ? `<p style="color:var(--danger); font-weight:700; font-size:0.85rem; margin-top:4px; margin-left:28px;">Venceu em: ${formatDate(job.prazo_pagamento)}</p>` : (!isPaid && !isCancelled && job.prazo_pagamento ? `<p style="color:var(--warning); font-weight:600; font-size:0.8rem; margin-top:4px; margin-left:28px;">Vencimento: ${formatDate(job.prazo_pagamento)}</p>` : '')}
                <div class="job-details" style="margin-left:28px;"> <!-- Indent slightly for checkbox -->
                    <p><strong>Placa:</strong> ${job.placa || ''} | ${job.modelo || ''}</p>
                    <div class="job-stats-box">
                        <p style="display:flex; justify-content:space-between;"><span>Tempo (${formatDuration(parseFloat(job.total_horas || 0))}):</span> <span>${parseFloat(job.custo_hora_extra || 0) > 0 ? '+ R$ ' + (job.custo_hora_extra || '0') : '-'}</span></p>
                        <p style="display:flex; justify-content:space-between;"><span>KM (${job.km_rodado || 0}):</span> <span>${kmExtra > 0 ? '+ R$ ' + kmExtra.toFixed(2) : '-'}</span></p>
                        <p style="display:flex; justify-content:space-between;"><span>Serviço Base:</span> <span>R$ ${(valorServico - kmExtra - parseFloat(job.custo_hora_extra || 0)).toFixed(2)}</span></p>
                        
                        <div style="border-top:1px solid var(--border); margin-top:8px; padding-top:8px;">
                             ${custosExtras > 0 ? `<p style="display:flex; justify-content:space-between; color:var(--danger)"><span>+ Gastos:</span> <span>R$ ${custosExtras.toFixed(2)}</span></p>` : ''}
                            <p style="display:flex; justify-content:space-between; font-weight:800; font-size:1.1em; color:var(--primary);"><span>TOTAL:</span> <span>R$ ${totalReceber.toFixed(2)}</span></p>
                        </div>
                    </div>
                    <p><small>${formatDate(job.data_inicio)} ${job.hora_inicio || ''} - ${job.hora_fim || ''}</small></p>
                    ${job.obs ? `<p style="margin-top:4px; font-style:italic; font-size:0.85em; opacity:0.8;">"${job.obs}"</p>` : ''}
                </div>
                <div style="margin-top:12px; display:flex; gap:10px; flex-wrap:wrap; margin-left:28px;">
                    ${msgButton}
                    <button class="btn-primary" style="flex:1; background:var(--info); padding:10px;" onclick="window.generateOccurrenceReport('${job.id}')">
                        📋 RELATÓRIO
                    </button>
                    <button class="btn-primary" style="flex:1; background:var(--text-muted); padding:10px;" onclick="window.editJob('${job.id}')">
                        ✏️ EDITAR
                    </button>
                    ${!isCancelled ? `<button class="btn-secondary" style="padding:10px; flex:1;" onclick="window.togglePayment('${job.id}')">
                        ${isPaid ? 'Marcar Pendente' : 'Marcar PAGO'}
                    </button>` : ''}
                    <button class="btn-secondary" style="padding:10px; width:auto; border-color:var(--danger); color:var(--danger);" onclick="window.deleteJob('${job.id}')">
                        🗑️
                    </button>
                </div>
            `;

            historyListEl.appendChild(card);
        } catch (e) {
            console.error("Erro ao renderizar registro de historico", e);
        }
    });

    updateBulkActionBar();
}

window.toggleSelection = function (id) {
    if (selectedJobs.has(id)) {
        selectedJobs.delete(id);
    } else {
        selectedJobs.add(id);
    }
    renderHistory(); // Re-render to show highlight
}

function getVisibleSelectedIds() {
    const visibleIds = new Set((window.currentFilteredJobs || []).map(j => j.id));
    // Prune any stale/hidden IDs from selectedJobs
    Array.from(selectedJobs).forEach(id => {
        if (!visibleIds.has(id)) selectedJobs.delete(id);
    });
    return Array.from(selectedJobs);
}

function updateBulkActionBar() {
    const bar = document.getElementById('bulk-actions');
    const countEl = document.getElementById('bulk-count');

    if (!bar) return;

    const activeIds = getVisibleSelectedIds();
    if (activeIds.length > 0) {
        bar.style.display = 'flex';
        countEl.textContent = `${activeIds.length} selecionado(s)`;
    } else {
        bar.style.display = 'none';
    }
}

async function runSafeBulkWrite(ids, actionType, updateData) {
    const CHUNK_SIZE = 50;
    let successCount = 0;
    let failCount = 0;
    let lastError = null;

    for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
        const chunk = ids.slice(i, i + CHUNK_SIZE);
        try {
            const batch = db.batch();
            chunk.forEach(id => {
                const ref = db.collection(JOBS_COLLECTION).doc(id);
                if (actionType === 'delete') {
                    batch.delete(ref);
                } else {
                    batch.update(ref, updateData);
                }
            });
            await batch.commit();
            successCount += chunk.length;
        } catch (batchErr) {
            console.warn("Batch falhou, tentando item por item:", batchErr);
            // Fallback item-by-item so valid docs still succeed and we isolate any blocked doc
            const results = await Promise.allSettled(chunk.map(id => {
                const ref = db.collection(JOBS_COLLECTION).doc(id);
                return actionType === 'delete' ? ref.delete() : ref.update(updateData);
            }));
            results.forEach((res, idx) => {
                if (res.status === 'fulfilled') {
                    successCount++;
                } else {
                    failCount++;
                    lastError = res.reason;
                    console.error(`Falha no documento ${chunk[idx]}:`, res.reason);
                }
            });
        }
    }

    return { successCount, failCount, lastError };
}

function formatFirestoreError(err) {
    const msg = (err && err.message) ? err.message : String(err || '');
    if (msg.includes('Missing or insufficient permissions') || (err && err.code === 'permission-denied')) {
        return "Permissão negada pelo Firebase (Missing or insufficient permissions).\n\nVerifique se as Regras do Firestore no Firebase Console expiraram (Modo de Teste dura 30 dias) ou se você precisa sair e fazer login novamente.";
    }
    return msg;
}

window.markSelectedAsPaid = async function () {
    const ids = getVisibleSelectedIds();
    if (ids.length === 0) return;
    if (!currentUser) {
        alert("Sessão expirada. Faça login novamente.");
        return;
    }
    if (!confirm(`Marcar ${ids.length} itens como PAGO?`)) return;

    try {
        const { successCount, failCount, lastError } = await runSafeBulkWrite(ids, 'update', { pagamento: 'PAGO' });

        selectedJobs.clear();
        renderHistory();

        if (failCount === 0) {
            alert(`${successCount} itens atualizados para PAGO!`);
        } else if (successCount > 0) {
            alert(`${successCount} itens atualizados para PAGO, mas ${failCount} falharam:\n\n${formatFirestoreError(lastError)}`);
        } else {
            alert(`Erro ao atualizar em massa:\n\n${formatFirestoreError(lastError)}`);
        }
    } catch (e) {
        alert("Erro ao atualizar em massa: " + formatFirestoreError(e));
    }
}

window.deleteSelectedJobs = async function () {
    const ids = getVisibleSelectedIds();
    if (ids.length === 0) return;
    if (!currentUser) {
        alert("Sessão expirada. Faça login novamente.");
        return;
    }
    if (!confirm(`Mover ${ids.length} itens para a LIXEIRA?`)) return;

    try {
        const { successCount, failCount, lastError } = await runSafeBulkWrite(ids, 'update', { status: 'EXCLUIDO' });

        selectedJobs.clear();
        renderHistory();
        renderTrash();

        if (failCount === 0) {
            alert(`${successCount} itens movidos para a lixeira!`);
        } else if (successCount > 0) {
            alert(`${successCount} itens movidos para a lixeira, mas ${failCount} falharam:\n\n${formatFirestoreError(lastError)}`);
        } else {
            alert(`Erro ao excluir em massa:\n\n${formatFirestoreError(lastError)}`);
        }
    } catch (e) {
        alert("Erro ao excluir em massa: " + formatFirestoreError(e));
    }
}

function formatDate(dateStr) {
    if (!dateStr || typeof dateStr !== 'string') return '';
    try {
        const parts = dateStr.split('-');
        if (parts.length >= 3) return `${parts[2]}/${parts[1]}`;
        return dateStr;
    } catch (e) {
        return '';
    }
}

function formatDuration(decimalHours) {
    if (isNaN(decimalHours) || decimalHours === null || decimalHours === undefined) return '0h 00m';
    try {
        const hrs = Math.floor(decimalHours);
        const mins = Math.round((decimalHours - hrs) * 60);
        return `${hrs}h ${mins.toString().padStart(2, '0')}m`;
    } catch (e) {
        return '0h 00m';
    }
}

function setupNav() {
    document.querySelectorAll('.nav-item').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            document.querySelectorAll('.view').forEach(v => v.style.display = 'none');
            const targetId = btn.getAttribute('data-target');
            document.getElementById(targetId).style.display = 'block';
            window.scrollTo(0, 0);
        });
    });
}

// Global Actions (Logic unchanged, but safety check)
window.finishJob = async function (id) {
    if (!currentUser) return; // Safety
    try {
        const job = jobs.find(j => j.id === id);
        if (!job) { alert("Serviço não syncado ou não encontrado."); return; }

        const kmInput = document.getElementById(`km-${job.id}`);
        let kmVal = 0;
        let kmFinalVal = null;

        if (kmInput) {
            const rawVal = parseFloat(kmInput.value) || 0;
            if (job.km_inicial) {
                // If we have initial, input is Final KM
                kmFinalVal = rawVal;
                kmVal = rawVal - job.km_inicial;
                if (kmVal < 0) kmVal = 0; // Sanity check
            } else {
                // Otherwise input is Total KM
                kmVal = rawVal;
            }
        }

        const now = new Date();
        let start = parseLocalDateTime(job.data_inicio, job.hora_inicio) || new Date(`${job.data_inicio}T${job.hora_inicio}`);
        const end = now;
        let diffMs = end - start;
        let fixedDataInicio = null;

        // Fix midnight rollover / legacy UTC-3 date-ahead bug:
        // If start appears more than 1 hour in the future relative to now (e.g. started at 22:00 with next day's UTC date and finished at 00:30),
        // check if shifting start back by 1 day yields a valid duration within 0..24h.
        if (diffMs < 0 && (start - end) > 60 * 60 * 1000) {
            const adjustedStart = new Date(start.getTime() - 24 * 60 * 60 * 1000);
            const adjustedDiff = end - adjustedStart;
            if (adjustedDiff >= 0 && adjustedDiff < 24 * 60 * 60 * 1000) {
                start = adjustedStart;
                diffMs = adjustedDiff;
                fixedDataInicio = getLocalDateString(adjustedStart);
            }
        }

        if (isNaN(diffMs) || diffMs < 0) diffMs = 0;
        const diffHrs = diffMs / (1000 * 60 * 60);
        const diffMins = diffMs / (1000 * 60);

        let updates = {
            km_rodado: kmVal,
            km_final: kmFinalVal, // Save final for reference
            data_fim: getLocalDateString(now), // Local date (fixes UTC-3 rollover bug)
            hora_fim: now.toTimeString().slice(0, 5),
            total_horas: diffHrs.toFixed(2)
        };
        if (fixedDataInicio) {
            updates.data_inicio = fixedDataInicio;
        }
        if (job.pagamento !== 'PAGO' && !job.prazo_pagamento) {
            updates.prazo_pagamento = computeDueDateForCompany(job.empresa, fixedDataInicio || job.data_inicio);
        }

        let isCancelled = false;
        if (diffMins < 10) {
            if (confirm(`Atenção: Serviço durou apenas ${Math.round(diffMins)} minutos.\n\nFoi CANCELAMENTO (Sem custo)?\n[OK] = Sim, Cancelado (R$ 0)\n[Cancelar] = Não, foi Serviço (Cobrar Normal)`)) {
                isCancelled = true;
                updates.status = 'CANCELADO';
            } else {
                updates.status = 'FINALIZADO';
            }
        } else {
            if (!confirm(`Finalizar serviço da placa ${job.placa}?`)) return;
            updates.status = 'FINALIZADO';
        }

        const tempJob = { ...job, ...updates };
        updates.valor_final = calculateValue(tempJob).toFixed(2);
        updates.custo_hora_extra = tempJob.custo_hora_extra;
        updates.custo_km_extra = tempJob.custo_km_extra;

        // Compat Syntax: db.collection().doc().update()
        await db.collection(JOBS_COLLECTION).doc(id).update(updates);

        if (isCancelled) {
            // alert("Cancelado com sucesso."); // Removed user feedback to be faster
        } else {
            // alert("Serviço finalizado e salvo na nuvem!"); // Removed
        }

        // Redirect to History
        document.querySelector('[data-target="history-view"]').click();

    } catch (err) {
        console.error("Error finishing:", err);
        alert("Erro ao finalizar: " + err.message);
    }
};

window.togglePayment = async function (id) {
    const job = jobs.find(j => j.id === id);
    if (!job) return;
    try {
        const newStatus = job.pagamento === 'PAGO' ? 'PENDENTE' : 'PAGO';
        // Compat Syntax
        await db.collection(JOBS_COLLECTION).doc(id).update({ pagamento: newStatus });
    } catch (e) {
        alert("Erro ao atualizar pagamento: " + e.message);
    }
};

window.deleteJob = async function (id) {
    if (confirm('Mover este item para a lixeira? (Ele não aparecerá mais no app, mas ficará salvo no banco)')) {
        try {
            await db.collection(JOBS_COLLECTION).doc(id).update({ status: 'EXCLUIDO' });
        } catch (e) {
            alert("Erro ao remover: " + e.message);
        }
    }
};

window.editJob = function (id) {
    const job = jobs.find(j => j.id === id);
    if (!job) return;

    editingJobId = id;
    const isFinished = job.status === 'FINALIZADO' || job.status === 'CANCELADO';

    // Populate Fields
    document.getElementById('empresa').value = job.empresa;
    // Handle Radio
    const radios = document.getElementsByName('pagamento');
    for (const r of radios) {
        if (r.value === job.pagamento) r.checked = true;
    }

    // Toggle Prazo Visibility based on loaded value
    const divPrazo = document.getElementById('div-prazo');
    if (job.pagamento === 'PRAZO') {
        divPrazo.style.display = 'block';
        document.getElementById('prazo_pagamento').value = job.prazo_pagamento || '';
    } else {
        divPrazo.style.display = 'none';
        document.getElementById('prazo_pagamento').value = '';
    }

    // Handle Chips
    tipoInput.value = job.tipo;
    renderChips(); // Update visual state

    document.getElementById('data_inicio').value = job.data_inicio;
    document.getElementById('data_inicio').removeAttribute('readonly');

    document.getElementById('hora_inicio').value = job.hora_inicio;
    document.getElementById('hora_inicio').removeAttribute('readonly');
    document.getElementById('placa').value = job.placa;
    document.getElementById('modelo').value = job.modelo;
    document.getElementById('custos').value = job.custos || '';
    document.getElementById('km_inicial').value = job.km_inicial || '';
    document.getElementById('obs').value = job.obs || '';

    // Toggle Edit Fields
    const editFields = document.getElementById('edit-fields');
    if (isFinished) {
        editFields.style.display = 'block';
        document.getElementById('data_fim').value = job.data_fim || '';
        document.getElementById('hora_fim').value = job.hora_fim || '';

        // Logic for KM Final vs Total
        const kmLabel = document.querySelector('label[for="km_final"]');
        const kmInput = document.getElementById('km_final');
        if (job.km_inicial) {
            kmLabel.textContent = `KM Final (Início: ${job.km_inicial})`;
            kmInput.placeholder = "Odômetro Final";
            // If creating from finished, km_rodado is total. We try to infer final.
            kmInput.value = job.km_final || (parseFloat(job.km_rodado) + parseFloat(job.km_inicial)) || '';
        } else {
            kmLabel.textContent = "KM Total Rodado";
            kmInput.placeholder = "Total KM";
            kmInput.value = job.km_rodado || '';
        }
    } else {
        editFields.style.display = 'none';
        document.getElementById('data_fim').value = '';
        document.getElementById('hora_fim').value = '';
        document.getElementById('km_final').value = '';
    }

    // Change Button Text
    const btn = document.getElementById('btn-submit-job');
    btn.textContent = "ATUALIZAR SERVIÇO";
    btn.classList.add('btn-warning');

    // Switch View
    document.querySelector('[data-target="form-view"]').click();
    window.scrollTo(0, 0);

    // Show Cancel Button (Dynamic creation)
    let cancelBtn = document.getElementById('btn-cancel-edit');
    if (!cancelBtn) {
        cancelBtn = document.createElement('button');
        cancelBtn.id = 'btn-cancel-edit';
        cancelBtn.type = 'button';
        cancelBtn.textContent = "CANCELAR EDIÇÃO";
        cancelBtn.className = "btn-secondary";
        cancelBtn.style.marginTop = "10px";
        cancelBtn.style.color = "var(--text-muted)";
        cancelBtn.style.borderColor = "var(--border)";
        cancelBtn.onclick = window.cancelEdit;
        entryForm.appendChild(cancelBtn);
    }
    cancelBtn.style.display = 'block';
};

window.cancelEdit = function () {
    editingJobId = null;
    entryForm.reset();
    resetFormTime();
    renderChips();
    document.getElementById('edit-fields').style.display = 'none';

    const btn = document.getElementById('btn-submit-job');
    btn.textContent = "INICIAR SERVIÇO";
    btn.classList.remove('btn-warning');

    const cancelBtn = document.getElementById('btn-cancel-edit');
    if (cancelBtn) cancelBtn.style.display = 'none';

    // Reset Prazo
    document.getElementById('div-prazo').style.display = 'none';
};

// LIVE PREVIEW LOGIC
function setupEditListeners() {
    const inputs = [
        'data_inicio', 'hora_inicio', 'data_fim', 'hora_fim',
        'km_final', 'custos', 'empresa', 'tipo_acionamento', 'placa', 'modelo'
    ];

    inputs.forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener('input', updateEditPreview);
            el.addEventListener('change', updateEditPreview);
        }
    });
}

function updateEditPreview() {
    if (!editingJobId) return;

    const startD = document.getElementById('data_inicio').value;
    const startT = document.getElementById('hora_inicio').value;
    const endD = document.getElementById('data_fim').value;
    const endT = document.getElementById('hora_fim').value;
    const kmF = parseFloat(document.getElementById('km_final').value) || 0;
    const kmI = parseFloat(document.getElementById('km_inicial').value) || 0;

    if (!startD || !startT || !endD || !endT) {
        document.getElementById('edit-preview').style.display = 'none';
        return;
    }

    const start = parseLocalDateTime(startD, startT);
    const end = parseLocalDateTime(endD, endT);

    let diffMs = (start && end) ? (end - start) : 0;
    if (diffMs < 0) diffMs = 0;
    const diffHrs = diffMs / (1000 * 60 * 60);

    // Calculate effective KM
    let effectiveKm = kmF;
    if (kmI > 0) {
        effectiveKm = kmF - kmI;
        if (effectiveKm < 0) effectiveKm = 0;
    }

    const tempJob = {
        empresa: document.getElementById('empresa').value,
        tipo: tipoInput.value,
        total_horas: diffHrs.toFixed(2),
        km_rodado: effectiveKm,
        custos: parseFloat(document.getElementById('custos').value) || 0
    };

    const newVal = calculateValue(tempJob);

    const previewBox = document.getElementById('edit-preview');
    const previewText = document.getElementById('preview-val-text');
    previewBox.style.display = 'block';

    previewText.textContent = `R$ ${newVal.toFixed(2)}`;
    previewText.style.color = newVal === 0 ? 'var(--text-muted)' : 'var(--success)';
}

window.generateCollectionMessage = function (id) {
    const job = jobs.find(j => j.id === id);
    if (!job) return;

    const valorServico = parseFloat(job.valor_final || 0);
    const custosExtras = parseFloat(job.custos || 0);
    const total = (valorServico + custosExtras).toFixed(2);
    const vencimento = formatDate(job.prazo_pagamento);

    // Greeting based on time of day
    const hour = new Date().getHours();
    let greeting = 'Bom dia';
    if (hour >= 18) greeting = 'Boa noite';

    const durationStr = formatDuration(parseFloat(job.total_horas || 0));

    let msg = `${greeting}, tudo bem?
Passando para lembrar do pagamento referente ao serviço da placa *${job.placa}* (${job.modelo}).

📅 Data: ${formatDate(job.data_inicio)}
⏰ Horário: ${job.hora_inicio} às ${job.hora_fim} (${durationStr})
${custosExtras > 0 ? `\n💰 Serviço: R$ ${valorServico.toFixed(2)}\n📝 Custos Extras: R$ ${custosExtras.toFixed(2)}` : ''}
💲 *Valor Total: R$ ${total}*
⚠️ Vencimento: *${vencimento}*`;

    if (userProfile && userProfile.pix_key) {
        msg += `\n\n🔑 *Chave PIX:* ${userProfile.pix_key}`;
    }

    msg += `\n\nEstou à disposição caso precise de algo. Obrigado!`;

    try {
        const encodedMsg = encodeURIComponent(msg);
        window.open(`https://wa.me/?text=${encodedMsg}`, '_blank');
    } catch (err) {
        navigator.clipboard.writeText(msg);
        alert('Mensagem copiada para a área de transferência!');
    }
};

let currentReportJobId = null;

function buildOccurrenceReportText(job, includeValues) {
    const durationStr = formatDuration(parseFloat(job.total_horas || 0));
    const valorServico = parseFloat(job.valor_final || 0);
    const custosExtras = parseFloat(job.custos || 0);
    const total = (valorServico + custosExtras).toFixed(2);

    let msg = `🧾 *RELATÓRIO DE OCORRÊNCIA*

📅 Data: ${formatDate(job.data_inicio)}
🏢 Empresa: *${job.empresa || '---'}*
🚗 Veículo: *${job.modelo || '---'}*
🔢 Placa: *${job.placa || '---'}*
🔧 Tipo: ${job.tipo || '---'}
⏰ Horário: ${job.hora_inicio || ''} às ${job.hora_fim || ''} (${durationStr})`;

    if (includeValues) {
        msg += `

💰 Serviço: R$ ${valorServico.toFixed(2)}
${custosExtras > 0 ? `📝 Custos Extras: R$ ${custosExtras.toFixed(2)}\n` : ''}💲 *TOTAL: R$ ${total}*`;
    }

    msg += `

📝 Observações:
${job.obs ? job.obs : 'Sem ocorrências adicionais.'}

-----------------------------------
Operador: ${currentUser ? (currentUser.displayName || currentUser.email.split('@')[0]) : 'Sistema'}`;

    if (includeValues && userProfile && userProfile.pix_key) {
        msg += `\n🔑 Chave PIX: ${userProfile.pix_key}`;
    }

    return msg;
}

window.generateOccurrenceReport = function (id) {
    const job = jobs.find(j => j.id === id);
    if (!job) return;

    currentReportJobId = id;
    const modal = document.getElementById('report-modal');
    const checkbox = document.getElementById('report-include-values');
    const subtitle = document.getElementById('report-modal-subtitle');

    if (checkbox) checkbox.checked = false; // Padrão: SEM valores financeiros
    if (subtitle) subtitle.textContent = `${job.empresa || ''} • ${job.placa || ''}`;

    window.updateOccurrenceReportPreview();

    if (modal) {
        modal.style.display = 'flex';
    } else {
        // Fallback if modal element is missing
        const msg = buildOccurrenceReportText(job, false);
        window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank');
    }
};

window.updateOccurrenceReportPreview = function () {
    const job = jobs.find(j => j.id === currentReportJobId);
    if (!job) return;
    const includeValues = document.getElementById('report-include-values')?.checked || false;
    const previewEl = document.getElementById('report-preview-text');
    if (previewEl) {
        previewEl.value = buildOccurrenceReportText(job, includeValues);
    }
};

window.sendOccurrenceReportWhatsApp = function () {
    const previewEl = document.getElementById('report-preview-text');
    const msg = previewEl ? previewEl.value : '';
    if (!msg) return;
    try {
        window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank');
    } catch (err) {
        navigator.clipboard.writeText(msg);
        alert('Relatório copiado para a área de transferência!');
    }
    window.closeReportModal();
};

window.copyOccurrenceReport = function () {
    const previewEl = document.getElementById('report-preview-text');
    const msg = previewEl ? previewEl.value : '';
    if (!msg) return;
    navigator.clipboard.writeText(msg).then(() => {
        alert('Relatório copiado para a área de transferência!');
        window.closeReportModal();
    }).catch(() => {
        prompt('Copie o relatório:', msg);
    });
};

window.closeReportModal = function () {
    const modal = document.getElementById('report-modal');
    if (modal) modal.style.display = 'none';
    currentReportJobId = null;
};

window.copyPix = function () {
    const key = document.getElementById('pix-key');
    if (!key) return;
    key.select();
    key.setSelectionRange(0, 99999);
    navigator.clipboard.writeText(key.value).then(() => {
        alert("Chave PIX copiada! Obrigado pelo apoio! 👊");
    }).catch(err => {
        prompt("Copie a chave:", key.value);
    });
};

window.getJobsToExport = function() {
    const visibleJobs = window.currentFilteredJobs || [];
    if (selectedJobs.size > 0) {
        return visibleJobs.filter(j => selectedJobs.has(j.id));
    }
    return visibleJobs;
};

window.generateReport = function () {
    const reportJobs = window.getJobsToExport();
    
    if (reportJobs.length === 0) {
        alert("Nenhum serviço sendo exibido. Filtre algo antes de exportar.");
        return;
    }

    const includeValues = document.getElementById('export-include-values')?.checked || false;

    let totalRevenue = 0;
    let totalCount = reportJobs.length;
    let text = `📊 *RELATÓRIO DE SERVIÇOS*\n\n`;

    reportJobs.forEach(job => {
        const valor = parseFloat(job.valor_final || 0) + parseFloat(job.custos || 0);
        if (job.status !== 'CANCELADO') totalRevenue += valor;

        const dateParts = job.data_inicio ? job.data_inicio.split('-') : ['','',''];
        const dateBr = dateParts.length === 3 ? `${dateParts[2]}/${dateParts[1]}` : '';

        let icon = '✅';
        if (job.status === 'ATIVO') icon = '⏳';
        if (job.status === 'CANCELADO') icon = '🚫';

        text += `${icon} ${dateBr} - *${job.placa}* - ${job.empresa}\n`;
        if (includeValues) {
            text += `   R$ ${valor.toFixed(2)} (${job.status})\n`;
        } else {
            text += `   ${job.tipo || ''} (${job.status})\n`;
        }
    });

    text += `\n-----------------------------------\n`;
    text += `📝 *Total Serviços:* ${totalCount}\n`;
    if (includeValues) {
        text += `💰 *Faturamento:* R$ ${totalRevenue.toFixed(2)}\n`;
    }

    navigator.clipboard.writeText(text).then(() => {
        alert("Relatório copiado! Cole no WhatsApp ou Email.");
    }).catch(err => {
        console.error(err);
        prompt("Copie o relatório:", text);
    });
};

window.exportToExcel = function() {
    const reportJobs = window.getJobsToExport();

    if (reportJobs.length === 0) {
        alert("Nenhum serviço sendo exibido na tela.");
        return;
    }

    const includeValues = document.getElementById('export-include-values')?.checked || false;

    let csvContent = "data:text/csv;charset=utf-8,";
    if (includeValues) {
        csvContent += "Data,Placa,Modelo,Empresa,Tipo,Tempo,KM Extra,Valor Servico,Custos Extras,Total,Status,Pagamento\n";
    } else {
        csvContent += "Data,Placa,Modelo,Empresa,Tipo,Tempo,Status,Pagamento\n";
    }

    reportJobs.forEach(job => {
        const data = formatDate(job.data_inicio);
        const placa = job.placa || '';
        const modelo = job.modelo || '';
        const empresa = job.empresa || '';
        const tipo = job.tipo || '';
        const tempo = formatDuration(parseFloat(job.total_horas || 0));
        const status = job.status || '';
        const pag = job.pagamento || '';

        if (includeValues) {
            const kmExtra = parseFloat(job.custo_km_extra || 0).toFixed(2);
            const valorServico = parseFloat(job.valor_final || 0).toFixed(2);
            const custos = parseFloat(job.custos || 0).toFixed(2);
            const total = (parseFloat(valorServico) + parseFloat(custos)).toFixed(2);
            csvContent += `"${data}","${placa}","${modelo}","${empresa}","${tipo}","${tempo}","${kmExtra}","${valorServico}","${custos}","${total}","${status}","${pag}"\n`;
        } else {
            csvContent += `"${data}","${placa}","${modelo}","${empresa}","${tipo}","${tempo}","${status}","${pag}"\n`;
        }
    });

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `Relatorio_Exportado.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
};

window.exportToPDF = function() {
    const reportJobs = window.getJobsToExport();

    if (reportJobs.length === 0) {
        alert("Nenhum serviço sendo exibido na tela.");
        return;
    }

    const includeValues = document.getElementById('export-include-values')?.checked || false;

    let totalRevenue = 0;
    let html = `
        <html>
        <head>
            <title>Relatório de Serviços</title>
            <style>
                body { font-family: Arial, sans-serif; padding: 20px; color: #333; }
                h1 { text-align: center; color: #2c3e50; }
                table { width: 100%; border-collapse: collapse; margin-top: 20px; font-size: 14px; }
                th, td { border: 1px solid #ddd; padding: 8px; text-align: left; }
                th { background-color: #f4f4f4; }
                .total { font-weight: bold; font-size: 1.2em; text-align: right; margin-top: 20px; }
                @media print {
                    @page { margin: 1cm; }
                }
            </style>
        </head>
        <body>
            <h1>${includeValues ? 'Relatório de Faturamento' : 'Relatório de Serviços'}</h1>
            <p><strong>Gerado em:</strong> ${new Date().toLocaleDateString('pt-BR')}</p>
            <table>
                <thead>
                    <tr>
                        <th>Data</th>
                        <th>Placa</th>
                        <th>Empresa</th>
                        <th>Tipo</th>
                        ${includeValues ? '<th>Valor (R$)</th>' : ''}
                        <th>Status</th>
                    </tr>
                </thead>
                <tbody>
    `;

    reportJobs.forEach(job => {
        const valor = parseFloat(job.valor_final || 0) + parseFloat(job.custos || 0);
        if (job.status !== 'CANCELADO') totalRevenue += valor;
        const dataStr = formatDate(job.data_inicio);

        html += `
            <tr>
                <td>${dataStr}</td>
                <td>${job.placa || ''}</td>
                <td>${job.empresa || ''}</td>
                <td>${job.tipo || ''}</td>
                ${includeValues ? `<td>${valor.toFixed(2)}</td>` : ''}
                <td>${job.status}</td>
            </tr>
        `;
    });

    html += `
                </tbody>
            </table>
            ${includeValues ? `<div class="total">Faturamento Total: R$ ${totalRevenue.toFixed(2)}</div>` : `<div class="total">Total de Serviços: ${reportJobs.length}</div>`}
        </body>
        </html>
    `;

    const printWin = window.open('', '_blank');
    printWin.document.write(html);
    printWin.document.close();
    printWin.focus();
    setTimeout(() => {
        printWin.print();
    }, 250);
};

window.selectAllVisible = function() {
    const visibleJobs = window.currentFilteredJobs || [];
    if (visibleJobs.length === 0) return;
    
    // Toggle: if all are selected, deselect all. Else, select all.
    const allSelected = visibleJobs.every(j => selectedJobs.has(j.id));
    
    if (allSelected) {
        visibleJobs.forEach(j => selectedJobs.delete(j.id));
    } else {
        visibleJobs.forEach(j => selectedJobs.add(j.id));
    }
    renderHistory();
};


window.deleteJob = async function (id) {
    if (!confirm("Mover este registro para a LIXEIRA? \n(Você poderá restaurá-lo depois)")) return;
    try {
        await db.collection(JOBS_COLLECTION).doc(id).update({ status: 'EXCLUIDO' });
        // alert("Movido para a lixeira."); // User sees UI update, maybe no alert needed or toast? keeping it simple
    } catch (e) {
        alert("Erro ao excluir: " + e.message);
    }
};


// Trash Selection State
let selectedTrashJobs = new Set();

function renderTrash() {
    const trashListEl = document.getElementById('trash-list');
    if (!trashListEl) return;

    trashListEl.innerHTML = '';
    const trashedJobs = jobs.filter(j => j.status === 'EXCLUIDO');

    if (trashedJobs.length === 0) {
        trashListEl.innerHTML = '<div style="text-align:center; padding:40px; color:var(--text-muted);"><p>A lixeira está vazia.</p></div>';
        updateTrashBulkActionBar();
        return;
    }

    // Sort by most recent
    trashedJobs.sort((a, b) => {
        const defaultDate = new Date(0).getTime();
        const dateA = (a.data_inicio && a.hora_inicio) ? new Date(a.data_inicio + 'T' + a.hora_inicio).getTime() : defaultDate;
        const dateB = (b.data_inicio && b.hora_inicio) ? new Date(b.data_inicio + 'T' + b.hora_inicio).getTime() : defaultDate;
        return (dateB || defaultDate) - (dateA || defaultDate);
    });

    trashedJobs.forEach(job => {
        try {
            const isSelected = selectedTrashJobs.has(job.id);

            const card = document.createElement('div');
            card.className = 'job-card';
            card.style.opacity = '0.7';
            card.style.border = '1px solid var(--border)';

            if (isSelected) {
                card.style.borderColor = "var(--primary)";
                card.style.backgroundColor = "rgba(0, 150, 255, 0.1)";
            }

            card.innerHTML = `
                <div class="job-header" style="display:flex; align-items:center; gap:10px;">
                    <input type="checkbox" class="job-checkbox" ${isSelected ? 'checked' : ''} onchange="window.toggleTrashSelection('${job.id}')" style="transform:scale(1.5); cursor:pointer;">
                    <div style="flex:1; display:flex; justify-content:space-between; align-items:center;">
                        <span class="job-title" style="text-decoration:line-through;">${job.empresa || ''}</span>
                        <span class="job-badge" style="background:var(--text-muted);">EXCLUÍDO</span>
                    </div>
                </div>

                <div class="job-details" style="margin-left:28px;">
                    <p><strong>Placa:</strong> ${job.placa || ''} | Data: ${formatDate(job.data_inicio)}</p>
                    <div style="margin-top:12px; display:flex; gap:10px;">
                         <button class="btn-primary" style="flex:1; background:var(--success);" onclick="window.restoreJob('${job.id}')">
                            ♻️ RESTAURAR
                        </button>
                        <button class="btn-secondary" style="flex:1; border-color:var(--danger); color:var(--danger);" onclick="window.permanentDeleteJob('${job.id}')">
                            ❌ APAGAR
                        </button>
                    </div>
                </div>
            `;
            trashListEl.appendChild(card);
        } catch (e) {
            console.error("Erro ao renderizar registro na lixeira", e);
        }
    });

    updateTrashBulkActionBar();
}

window.toggleTrashSelection = function (id) {
    if (selectedTrashJobs.has(id)) {
        selectedTrashJobs.delete(id);
    } else {
        selectedTrashJobs.add(id);
    }
    renderTrash();
};

function updateTrashBulkActionBar() {
    const bar = document.getElementById('trash-bulk-actions');
    const countEl = document.getElementById('trash-bulk-count');

    if (!bar) return;

    if (selectedTrashJobs.size > 0) {
        bar.style.display = 'flex';
        countEl.textContent = `${selectedTrashJobs.size} sel.`;
    } else {
        bar.style.display = 'none';
    }
}

window.restoreSelectedTrash = async function () {
    if (selectedTrashJobs.size === 0) return;
    if (!confirm(`Restaurar ${selectedTrashJobs.size} itens para o Histórico?`)) return;

    const ids = Array.from(selectedTrashJobs);
    try {
        const { successCount, failCount, lastError } = await runSafeBulkWrite(ids, 'update', { status: 'FINALIZADO' });

        selectedTrashJobs.clear();
        renderTrash();
        renderHistory();
        if (failCount === 0) {
            alert(`${successCount} itens restaurados!`);
        } else {
            alert(`${successCount} restaurados, ${failCount} falharam:\n\n${formatFirestoreError(lastError)}`);
        }
    } catch (e) {
        alert("Erro ao restaurar: " + formatFirestoreError(e));
    }
};

window.forceUpdateSystem = async function () {
    if (!confirm("Isso vai limpar o cache e RECARREGAR o sistema para a versão mais recente.\n\nFique tranquilo: Suas ocorrências estão salvas na nuvem e NÃO serão apagadas.\n\nDeseja continuar?")) return;

    try {
        // Unregister SW
        if ('serviceWorker' in navigator) {
            const registrations = await navigator.serviceWorker.getRegistrations();
            for (let registration of registrations) {
                await registration.unregister();
            }
        }

        // Clear Caches
        if ('caches' in window) {
            const keys = await caches.keys();
            await Promise.all(keys.map(key => caches.delete(key)));
        }

        alert("Cache limpo! O sistema será reiniciado.");
        window.location.reload(true);
    } catch (e) {
        alert("Erro ao limpar cache: " + e.message);
        window.location.reload();
    }
};

window.deleteSelectedTrash = async function () {
    if (selectedTrashJobs.size === 0) return;
    if (!confirm(`⚠️ APAGAR DEFINITIVAMENTE ${selectedTrashJobs.size} itens?\n\nEssa ação não tem volta!`)) return;

    const ids = Array.from(selectedTrashJobs);
    try {
        const { successCount, failCount, lastError } = await runSafeBulkWrite(ids, 'delete');

        selectedTrashJobs.clear();
        renderTrash();
        if (failCount === 0) {
            alert(`${successCount} itens apagados para sempre.`);
        } else {
            alert(`${successCount} apagados, ${failCount} falharam:\n\n${formatFirestoreError(lastError)}`);
        }
    } catch (e) {
        alert("Erro ao apagar: " + formatFirestoreError(e));
    }
};


window.restoreJob = async function (id) {
    if (!confirm("Restaurar este serviço para o Histórico?")) return;
    try {
        // Default to finished, or maybe active? Assuming finished is safer.
        await db.collection(JOBS_COLLECTION).doc(id).update({ status: 'FINALIZADO' });
        alert("Restaurado com sucesso!");
    } catch (e) {
        alert("Erro ao restaurar: " + e.message);
    }
};

window.permanentDeleteJob = async function (id) {
    if (!confirm("⚠️ ATENÇÃO: Isso apagará o registro PARA SEMPRE. Não tem volta.\n\nTem certeza?")) return;
    try {
        await db.collection(JOBS_COLLECTION).doc(id).delete();
        alert("Apagado definitivamente.");
    } catch (e) {
        alert("Erro ao apagar: " + e.message);
    }
}
