/**
 * app.js — Frontend logic for CreatorOS.
 *
 * Handles: authentication state, dynamic views (Auth vs Profile vs Generator vs History),
 * onboarding profile setup, custom vibe selector, typewriter stream rendering,
 * section-by-section regeneration, clipboard copy, delete project, and history navigation.
 */

// ─── State ────────────────────────────────────────────────────────────────────

const selectedVibes = new Set();
let isGenerating = false;

let clerkClient = null;
let isAuthEnabled = false;


// ─── DOM References ───────────────────────────────────────────────────────────

const $scriptInput = document.getElementById('script-input');
const $generateBtn = document.getElementById('generate-btn');
const $loadingBar = document.getElementById('loading-bar');
const $errorMsg = document.getElementById('error-msg');
const $outputArea = document.getElementById('output-area');
const $homeView = document.getElementById('home-view');
const $generatorView = document.getElementById('generator-view');
const $historyView = document.getElementById('history-view');
const $historyContent = document.getElementById('history-content');
const $navHome = document.getElementById('nav-home');
const $navCreate = document.getElementById('nav-create');
const $navHistory = document.getElementById('nav-history');
const $navSigninWrapper = document.getElementById('nav-signin-wrapper');
const $navSignin = document.getElementById('nav-signin');
const $heroGetStarted = document.getElementById('hero-get-started');

// Auth DOM
const $authView = document.getElementById('auth-view');
const $navSignoutWrapper = document.getElementById('nav-signout-wrapper');

// Profile Onboarding DOM
const $profileSetupView = document.getElementById('profile-setup-view');
const $profileForm = document.getElementById('profile-form');
const $profileFullName = document.getElementById('profile-fullname');
const $profileRole = document.getElementById('profile-role');
const $profileError = document.getElementById('profile-error');
const $navProfileGreeting = document.getElementById('nav-profile-greeting');

// Custom Vibes DOM
const $customVibeInput = document.getElementById('custom-vibe-input');

// Platform + Language (v2)
const $platformSelect = document.getElementById('platform-select');
const $languageSelect = document.getElementById('language-select');


// ─── API Wrapper ──────────────────────────────────────────────────────────────

/**
 * Custom fetch wrapper that automatically appends the Clerk JWT session token 
 * to the Authorization header if auth is active.
 */
async function apiFetch(url, options = {}) {
    if (isAuthEnabled && clerkClient && clerkClient.session) {
        try {
            const token = await clerkClient.session.getToken();
            if (token) {
                if (!options.headers) {
                    options.headers = {};
                }
                options.headers['Authorization'] = `Bearer ${token}`;
            }
        } catch (tokenErr) {
            console.error("Failed to retrieve Clerk token:", tokenErr);
        }
    }
    const response = await fetch(url, options);

    // If backend returns 401, redirect user to the sign-in screen
    if (response.status === 401 && isAuthEnabled && clerkClient) {
        console.warn("API returned 401. Session may have expired.");
        await clerkClient.signOut();
        window.location.hash = '#/signin';
        throw new Error("Session expired. Please log in again.");
    }
    return response;
}


// ─── Authentication & Onboarding Flow ─────────────────────────────────────────

async function initAuth() {
    try {
        const response = await fetch('/config');
        const config = await response.json();
        isAuthEnabled = config.auth_enabled;

        if (isAuthEnabled) {
            // Dynamically inject the ClerkJS CDN script tag
            if (!window.Clerk) {
                await new Promise((resolve, reject) => {
                    const script = document.createElement('script');
                    script.setAttribute('data-clerk-publishable-key', config.clerk_publishable_key);
                    script.async = true;
                    script.crossOrigin = 'anonymous';
                    script.src = 'https://cdn.jsdelivr.net/npm/@clerk/clerk-js@5/dist/clerk.browser.js';
                    script.addEventListener('load', resolve);
                    script.addEventListener('error', reject);
                    document.body.appendChild(script);
                });
            }

            clerkClient = window.Clerk;

            // Initialize ClerkJS with CSS variables for dynamic theming
            await clerkClient.load({
                appearance: {
                    variables: {
                        colorPrimary: 'var(--text)',
                        colorBackground: 'transparent',
                        colorText: 'var(--text)',
                        colorInputBackground: 'var(--border)',
                        colorInputText: 'var(--text)',
                        borderRadius: '16px',
                    },
                    elements: {
                        card: {
                            background: 'var(--ink-2)',
                            backdropFilter: 'blur(16px)',
                            WebkitBackdropFilter: 'blur(16px)',
                            border: '1px solid var(--border)',
                            boxShadow: '0 8px 32px 0 rgba(0, 0, 0, 0.25)',
                        },
                        headerTitle: {
                            fontFamily: 'DM Serif Display, Georgia, serif',
                            fontStyle: 'italic',
                            fontSize: '1.8rem',
                            color: 'var(--text)'
                        },
                        headerSubtitle: {
                            color: 'var(--text-muted)',
                        },
                        socialButtonsBlockButton: {
                            backgroundColor: 'transparent',
                            border: '1px solid var(--border-mid)',
                            color: 'var(--text)'
                        },
                        socialButtonsBlockButtonText: {
                            color: 'var(--text)'
                        },
                        formButtonPrimary: {
                            background: 'var(--text)',
                            color: 'var(--ink)',
                            border: '1px solid var(--border)',
                            fontFamily: 'Space Mono, monospace',
                            textTransform: 'uppercase',
                        },
                        formFieldInput: {
                            background: 'var(--border)',
                            border: '1px solid var(--border-mid)',
                            color: 'var(--text)'
                        },
                        footerActionLink: {
                            color: 'var(--accent)'
                        },
                        footer: {
                            background: 'var(--ink-2)',
                        },
                        footerActionText: {
                            color: 'var(--text-muted)'
                        }
                    }
                },
                localization: {
                    signIn: {
                        start: {
                            title: 'Sign in to CreatorOS',
                            subtitle: 'Welcome back! Please sign in to continue'
                        }
                    },
                    signUp: {
                        start: {
                            title: 'Join CreatorOS',
                            subtitle: 'Create an account to generate viral packs'
                        }
                    }
                }
            });

            // Handle Auth State
            let lastUserId = undefined;

            const handleAuthState = async (user) => {
                const currentUserId = user ? user.id : null;
                const isCallback = window.location.href.includes('sso-callback');
                
                if (currentUserId === lastUserId && !isCallback) return; // Prevent double-execution
                lastUserId = currentUserId;

                if (user) {
                    $authView.classList.add('hidden');
                    $navSignoutWrapper.classList.remove('hidden');
                    $navSigninWrapper.classList.add('hidden');
                    
                    // Clean up the URL (query params and hash)
                    if (isCallback || window.location.hash.startsWith('#/sign')) {
                        history.replaceState(null, null, window.location.pathname);
                    }
                    
                    await checkProfile();
                } else {
                    $navProfileGreeting.classList.add('hidden');
                    
                    const hash = window.location.hash;
                    if (hash.startsWith('#/signup')) {
                        showAuthScreen('signup');
                    } else if (hash.startsWith('#/signin')) {
                        showAuthScreen('signin');
                    } else if (isCallback) {
                        showAuthScreen('signin');
                    } else {
                        showHome();
                    }
                }
            };

            // 1. Check immediately after load
            await handleAuthState(clerkClient.user);

            // 2. Listen to future auth state changes
            clerkClient.addListener(async ({ user }) => {
                await handleAuthState(user);
            });
        } else {
            // Local Mode — disable auth and profile setups
            $authView.classList.add('hidden');
            $profileSetupView.classList.add('hidden');
            $navSignoutWrapper.classList.add('hidden');
            $navSigninWrapper.classList.add('hidden');
            $navProfileGreeting.classList.add('hidden');
            showHome();
        }
    } catch (err) {
        console.error("Failed to load auth config. Falling back to Local Mode:", err);
        $authView.classList.add('hidden');
        $profileSetupView.classList.add('hidden');
        $navSignoutWrapper.classList.add('hidden');
        $navSigninWrapper.classList.add('hidden');
        $navProfileGreeting.classList.add('hidden');
        showHome();
    }
}

async function checkProfile() {
    try {
        const response = await apiFetch('/profile');
        if (!response.ok) {
            const data = await response.json().catch(() => ({}));
            throw new Error(data.error || `Server error: ${response.status}`);
        }
        const data = await response.json();

        if (data.profile_exists) {
            $profileSetupView.classList.add('hidden');
            $navProfileGreeting.textContent = `Hey, ${data.full_name}`;
            $navProfileGreeting.classList.remove('hidden');
            showGenerator();
        } else {
            // Block and show onboarding profile setup
            // Pre-fill fullname from Clerk user metadata if available
            if (clerkClient && clerkClient.user) {
                const name = clerkClient.user.fullName || '';
                if ($profileFullName) {
                    $profileFullName.value = name;
                }
            }
            showProfileSetupScreen();
        }
    } catch (err) {
        console.error("Failed to retrieve profile: ", err);
        if (isAuthEnabled && clerkClient) {
            if (!clerkClient.user) {
                window.location.hash = '#/signin';
                return;
            }
        }
        showGenerator();
    }
}

function showHome() {
    $generatorView.classList.add('hidden');
    $historyView.classList.add('hidden');
    $profileSetupView.classList.add('hidden');
    $authView.classList.add('hidden');
    $homeView.classList.remove('hidden');
    
    $navHome.classList.add('active');
    $navCreate.classList.remove('active');
    $navHistory.classList.remove('active');

    // Show navigation options
    $navHome.parentElement.classList.remove('hidden');
    
    if (!isAuthEnabled) {
        $navCreate.parentElement.classList.remove('hidden');
        $navHistory.parentElement.classList.remove('hidden');
        $navSignoutWrapper.classList.add('hidden');
        $navSigninWrapper.classList.add('hidden');
    } else if (clerkClient && clerkClient.user) {
        $navCreate.parentElement.classList.remove('hidden');
        $navHistory.parentElement.classList.remove('hidden');
        $navSignoutWrapper.classList.remove('hidden');
        $navSigninWrapper.classList.add('hidden');
    } else {
        $navCreate.parentElement.classList.add('hidden');
        $navHistory.parentElement.classList.add('hidden');
        $navSignoutWrapper.classList.add('hidden');
        $navSigninWrapper.classList.remove('hidden');
    }
}

function showAuthScreen(mode = 'signin') {
    $homeView.classList.add('hidden');
    $generatorView.classList.add('hidden');
    $historyView.classList.add('hidden');
    $profileSetupView.classList.add('hidden');
    $authView.classList.remove('hidden');
    $navSignoutWrapper.classList.add('hidden');
    $navSigninWrapper.classList.remove('hidden');

    // Hide navigation options when logging in
    $navHome.parentElement.classList.add('hidden');
    $navCreate.parentElement.classList.add('hidden');
    $navHistory.parentElement.classList.add('hidden');

    // Mount Clerk prebuilt widget based on mode
    const container = document.getElementById('clerk-auth-container');
    if (container && clerkClient) {
        container.innerHTML = '';
        if (mode === 'signup') {
            clerkClient.mountSignUp(container, {
                routing: 'hash',
                signInUrl: window.location.origin + '/#/signin',
                fallbackRedirectUrl: window.location.origin,
                signUpFallbackRedirectUrl: window.location.origin
            });
        } else {
            clerkClient.mountSignIn(container, {
                routing: 'hash',
                signUpUrl: window.location.origin + '/#/signup',
                fallbackRedirectUrl: window.location.origin,
                signUpFallbackRedirectUrl: window.location.origin
            });
        }
    }
}

function showProfileSetupScreen() {
    $homeView.classList.add('hidden');
    $generatorView.classList.add('hidden');
    $historyView.classList.add('hidden');
    $authView.classList.add('hidden');
    $profileSetupView.classList.remove('hidden');
    $navSignoutWrapper.classList.remove('hidden');
    $navSigninWrapper.classList.add('hidden');

    // Hide navigation links until profile is completed
    $navHome.parentElement.classList.add('hidden');
    $navCreate.parentElement.classList.add('hidden');
    $navHistory.parentElement.classList.add('hidden');
}

function handleRouting() {
    const hash = window.location.hash;
    if (hash.startsWith('#/signup')) {
        showAuthScreen('signup');
    } else if (hash.startsWith('#/signin')) {
        showAuthScreen('signin');
    } else if (hash === '') {
        if (isAuthEnabled && clerkClient && clerkClient.user) {
            showGenerator();
        } else {
            showHome();
        }
    }
}

async function handleProfileSubmit(event) {
    event.preventDefault();
    $profileError.textContent = '';

    const fullName = $profileFullName.value.trim();
    const role = $profileRole.value;

    if (!fullName || !role) {
        $profileError.textContent = 'Name and Role are required.';
        return;
    }

    const btn = event.target.querySelector('button');
    const originalText = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Saving...';

    try {
        const response = await apiFetch('/profile', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ full_name: fullName, role: role })
        });

        if (!response.ok) {
            const data = await response.json();
            throw new Error(data.error || 'Failed to save profile details.');
        }

        $profileSetupView.classList.add('hidden');
        $navProfileGreeting.textContent = `Hey, ${fullName}`;
        $navProfileGreeting.classList.remove('hidden');
        showGenerator();

    } catch (err) {
        $profileError.textContent = err.message || 'Connection error — try again.';
    } finally {
        btn.disabled = false;
        btn.textContent = originalText;
    }
}

async function handleSignOut() {
    if (clerkClient) {
        await clerkClient.signOut();
    }
}


// ─── View Switching ───────────────────────────────────────────────────────────

function showGenerator() {
    $homeView.classList.add('hidden');
    $authView.classList.add('hidden');
    $profileSetupView.classList.add('hidden');
    $historyView.classList.add('hidden');
    $generatorView.classList.remove('hidden');
    
    $navHome.classList.remove('active');
    $navCreate.classList.add('active');
    $navHistory.classList.remove('active');

    // Show navigation options when logged in
    $navHome.parentElement.classList.remove('hidden');
    $navCreate.parentElement.classList.remove('hidden');
    $navHistory.parentElement.classList.remove('hidden');
    if (isAuthEnabled) {
        $navSignoutWrapper.classList.remove('hidden');
        $navSigninWrapper.classList.add('hidden');
    }
}

function showHistory() {
    $homeView.classList.add('hidden');
    $authView.classList.add('hidden');
    $profileSetupView.classList.add('hidden');
    $generatorView.classList.add('hidden');
    $historyView.classList.remove('hidden');
    
    $navHome.classList.remove('active');
    $navCreate.classList.remove('active');
    $navHistory.classList.add('active');

    // Show navigation options when logged in
    $navHome.parentElement.classList.remove('hidden');
    $navCreate.parentElement.classList.remove('hidden');
    $navHistory.parentElement.classList.remove('hidden');
    if (isAuthEnabled) {
        $navSignoutWrapper.classList.remove('hidden');
        $navSigninWrapper.classList.add('hidden');
    }
    fetchHistory();
}


// ─── Vibe Selection ───────────────────────────────────────────────────────────

function toggleVibe(el) {
    const vibe = el.dataset.vibe;

    if (selectedVibes.has(vibe)) {
        if (selectedVibes.size <= 1) return; // Don't allow deselecting the last vibe
        selectedVibes.delete(vibe);
        el.classList.remove('selected');
    } else {
        selectedVibes.add(vibe);
        el.classList.add('selected');
    }

    updateGenerateButton();
}

function updateGenerateButton() {
    const hasScript = $scriptInput.value.trim().length > 0;
    const hasVibes = selectedVibes.size > 0 || $customVibeInput.value.trim().length > 0;
    const $generateBtn = document.getElementById('generate-btn');
    if ($generateBtn) {
        $generateBtn.disabled = !hasScript || !hasVibes || isGenerating;
    }
}


// ─── Incremental JSON Parser ──────────────────────────────────────────────────

/**
 * Parses a partially generated JSON string chunk by balance correcting 
 * unescaped quotes, unclosed arrays, and open braces.
 */
function parsePartialJSON(jsonString) {
    let str = jsonString.trim();
    if (!str.startsWith('{')) return null;

    // Fast path for complete valid JSON
    try {
        return JSON.parse(str);
    } catch (e) {
        // Fall through to partial JSON recovery
    }

    // Track string state so brackets inside strings are ignored
    let inString = false;
    let escaped = false;
    const openBrackets = [];

    for (let i = 0; i < str.length; i++) {
        const char = str[i];
        if (escaped) {
            escaped = false;
            continue;
        }
        if (char === '\\' && inString) {
            escaped = true;
            continue;
        }
        if (char === '"') {
            inString = !inString;
            continue;
        }
        if (!inString) {
            if (char === '{' || char === '[') {
                openBrackets.push(char);
            } else if (char === '}' || char === ']') {
                openBrackets.pop();
            }
        }
    }

    // Drop trailing backslash inside an unclosed string before closing quote
    if (inString) {
        if (escaped) {
            str = str.slice(0, -1);
        }
        str += '"';
    } else {
        // Remove dangling trailing comma or colon outside strings
        str = str.replace(/,\s*$/, '');
        if (/:\s*$/.test(str)) {
            str += 'null';
        }
    }

    // Clean up trailing commas before closing symbols
    str = str.replace(/,\s*([}\]])/g, '$1');

    while (openBrackets.length > 0) {
        const lastOpen = openBrackets.pop();
        if (lastOpen === '{') str += '}';
        if (lastOpen === '[') str += ']';
    }

    try {
        return JSON.parse(str);
    } catch (e) {
        return null;
    }
}


// ─── Generate Flow with Token Streaming ───────────────────────────────────────

async function handleGenerate() {
    if (isGenerating) return;

    const script = $scriptInput.value.trim();
    const vibes = [...selectedVibes];

    // Read custom vibe inputs
    const customVibeText = $customVibeInput.value.trim();
    if (customVibeText) {
        const customParsed = customVibeText.split(',').map(v => v.trim()).filter(v => v.length > 0);
        customParsed.forEach(v => {
            if (!vibes.includes(v)) {
                vibes.push(v);
            }
        });
    }

    if (!script || vibes.length === 0) return;

    setLoading(true);
    hideError();

    // Prepare container
    $outputArea.innerHTML = '';
    $outputArea.classList.add('visible');

    try {
        const response = await apiFetch('/generate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                script,
                vibes,
                platform: $platformSelect.value,
                language: $languageSelect.value,
            }),
        });

        if (!response.ok) {
            const data = await response.json().catch(() => ({}));
            showError(data.error || `Request failed (${response.status}). Please try again.`);
            $outputArea.classList.remove('visible');
            return;
        }

        // Read stream readable body
        const reader = response.body.getReader();
        const decoder = new TextDecoder("utf-8");
        let buffer = "";
        let finalProjectId = null;
        let hasRendered = false;
        let streamError = null;

        while (true) {
            const { value, done } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });

            // Detect backend mid-stream error sentinel
            const errorIndex = buffer.indexOf('__ERROR__:');
            if (errorIndex !== -1) {
                streamError = buffer.substring(errorIndex + 10).trim() || 'Generation failed. Please try again.';
                break;
            }

            // Detect database auto-save ID suffix
            const separatorIndex = buffer.indexOf('\n__PROJECT_ID__:');
            let jsonString = buffer;
            if (separatorIndex !== -1) {
                jsonString = buffer.substring(0, separatorIndex);
                const projectIDStr = buffer.substring(separatorIndex + 16).trim();
                if (projectIDStr) {
                    finalProjectId = parseInt(projectIDStr, 10);
                }
            }

            // Stream parse and render typewriter card state
            const parsed = parsePartialJSON(jsonString);
            if (parsed) {
                renderPartialOutput(parsed, finalProjectId);
                hasRendered = true;
            }
        }

        if (streamError) {
            showError(streamError);
            if (!hasRendered) {
                $outputArea.classList.remove('visible');
            }
            return;
        }

        if (!hasRendered) {
            showError('No content was generated. Please try again.');
            $outputArea.classList.remove('visible');
            return;
        }

        // Clean up input fields
        $customVibeInput.value = '';

        // Smooth scroll to output
        setTimeout(() => {
            $outputArea.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 100);

    } catch (err) {
        if (!document.querySelector('#output-area .output-section')) {
            $outputArea.classList.remove('visible');
        }
        const msg = err && err.message && err.message.includes('Session expired')
            ? err.message
            : 'Connection error — check your network and try again.';
        showError(msg);
    } finally {
        setLoading(false);
    }
}

let errorTimer = null;

function setLoading(on) {
    isGenerating = on;
    $generateBtn.innerHTML = on ? '<span>Generating... ✨</span>' : '<span>Generate Creator Pack →</span>';
    $scriptInput.readOnly = on;
    $customVibeInput.readOnly = on;

    if (on) {
        $generateBtn.disabled = true;
        $loadingBar.classList.add('active');
    } else {
        $loadingBar.classList.remove('active');
        updateGenerateButton();
    }
}

function showError(message) {
    $errorMsg.textContent = message;
    $errorMsg.classList.add('visible');
    clearTimeout(errorTimer);
    errorTimer = setTimeout(hideError, 6000);
}

function hideError() {
    clearTimeout(errorTimer);
    $errorMsg.classList.remove('visible');
}


// ─── Partial & Full Output Rendering ──────────────────────────────────────────

function renderPartialOutput(data, projectId) {
    $outputArea.innerHTML = '';

    const sections = [];

    // Check key presence to show parsed parts incrementally
    if (data.hook !== undefined) {
        sections.push(renderHook(data.hook, projectId));
    }
    if (data.refined_script !== undefined) {
        sections.push(renderRefinedScript(data.refined_script, projectId));
    }
    if (data.shot_list !== undefined) {
        sections.push(renderShotList(data.shot_list, projectId));
    }
    if (data.onscreen_text !== undefined) {
        sections.push(renderOnScreenText(data.onscreen_text, projectId));
    }
    if (data.dialogue_notes !== undefined) {
        sections.push(renderDialogueNotes(data.dialogue_notes, projectId));
    }
    if (data.captions !== undefined) {
        sections.push(renderCaptions(data.captions, projectId));
    }
    if (data.hashtags !== undefined) {
        sections.push(renderHashtags(data.hashtags, projectId));
    }
    if (data.keywords !== undefined) {
        sections.push(renderKeywords(data.keywords, projectId));
    }

    sections.forEach((section, i) => {
        section.classList.add(`stagger-${i + 1}`);
        $outputArea.appendChild(section);
    });
}


// ─── Duration Estimation ──────────────────────────────────────────────────────

/**
 * Estimate reel duration from word count.
 * Speaking pace for social media ≈ 130 words/min.
 */
function estimateDuration(text) {
    if (!text || typeof text !== 'string') return null;
    const words = text.trim().split(/\s+/).filter(w => w.length > 0).length;
    if (words === 0) return null;
    const mins = words / 130;
    if (mins < 1) {
        const secs = Math.round(mins * 60);
        return `~${secs}s reel`;
    }
    return `~${Math.ceil(mins)} min reel`;
}


// ─── Section Renderers ────────────────────────────────────────────────────────

function renderHook(hook, projectId) {
    const text = hook || '—';
    return createSection('Hook', 1, `<p class="hook-text">${escapeHtml(text)}</p>`, text, 'Copy', 'hook', projectId);
}

function renderRefinedScript(script, projectId) {
    const text = script || '—';
    const durationLabel = estimateDuration(text);
    const durationBadge = durationLabel
        ? `<span class="duration-badge">${durationLabel}</span>`
        : '';
    return createSection('Refined Script', 2, `<p class="refined-text">${escapeHtml(text)}</p>`, text, 'Copy', 'refined_script', projectId, durationBadge);
}

function renderShotList(shots, projectId) {
    if (!shots || shots.length === 0) {
        return createSection('Shot List', 3, '<p class="text-muted">—</p>', '', '', 'shot_list', projectId);
    }

    const items = shots.map((s, i) => {
        const shotDirection = s?.shot || '';
        const shotLine = s?.line || '';
        return `
            <li class="shot-item">
                <span class="shot-number">${i + 1}</span>
                <div class="shot-content">
                    <div class="shot-direction">${escapeHtml(shotDirection)}</div>
                    <div class="shot-line">${shotLine ? `"${escapeHtml(shotLine)}"` : ''}</div>
                </div>
            </li>
        `;
    }).join('');

    const copyText = shots.map((s, i) => `${i + 1}. [${s?.shot || ''}] — "${s?.line || ''}"`).join('\n');
    return createSection('Shot List', 3, `<ol class="shot-list">${items}</ol>`, copyText, 'Copy', 'shot_list', projectId);
}

function renderOnScreenText(items, projectId) {
    if (!items || items.length === 0) {
        return createSection('On-Screen Text', 4, '<p>—</p>', '', '', 'onscreen_text', projectId);
    }

    const html = items.map(item => `
        <div class="two-col-item">
            <span class="two-col-label">${escapeHtml(item?.beat || '')}</span>
            <span class="two-col-value">${escapeHtml(item?.text || '')}</span>
        </div>
    `).join('');

    const copyText = items.map(item => `[${item?.beat || ''}]: "${item?.text || ''}"`).join('\n');
    return createSection('On-Screen Text', 4, `<div class="two-col-list">${html}</div>`, copyText, 'Copy', 'onscreen_text', projectId);
}

function renderDialogueNotes(items, projectId) {
    if (!items || items.length === 0) {
        return createSection('Dialogue Notes', 5, '<p>—</p>', '', '', 'dialogue_notes', projectId);
    }

    const html = items.map(item => `
        <div class="two-col-item">
            <span class="two-col-label">${escapeHtml(item?.moment || '')}</span>
            <span class="two-col-value">${escapeHtml(item?.suggestion || '')}</span>
        </div>
    `).join('');

    const copyText = items.map(item => `[${item?.moment || ''}]: "${item?.suggestion || ''}"`).join('\n');
    return createSection('Dialogue Notes', 5, `<div class="two-col-list">${html}</div>`, copyText, 'Copy', 'dialogue_notes', projectId);
}

function renderCaptions(captions, projectId) {
    if (!captions || captions.length === 0) {
        return createSection('Caption Pack', 6, '<p>—</p>', '', '', 'captions', projectId);
    }

    const html = captions.map((cap, i) => `
        <div class="caption-card">
            <p class="caption-text">${escapeHtml(cap)}</p>
            <button class="copy-btn" data-action="copy" data-copy-id="${storeText(cap)}">Copy</button>
        </div>
    `).join('');

    const allText = captions.join('\n\n');
    return createSection('Caption Pack', 6, `<div class="caption-list">${html}</div>`, allText, 'Copy All', 'captions', projectId);
}

function renderHashtags(tags, projectId) {
    if (!tags || tags.length === 0) {
        return createSection('Hashtags', 7, '<p>—</p>', '', '', 'hashtags', projectId);
    }

    const pills = tags.map(tag => `<span class="hashtag-pill">${escapeHtml(tag)}</span>`).join('');
    const copyText = tags.join(' ');
    return createSection('Hashtags', 7, `<div class="hashtag-row">${pills}</div>`, copyText, 'Copy All', 'hashtags', projectId);
}

function renderKeywords(keywords, projectId) {
    if (!keywords || keywords.length === 0) {
        return createSection('Keywords', 8, '<p>—</p>', '', '', 'keywords', projectId);
    }

    const text = `[${keywords.join(', ')}]`;
    return createSection('Keywords', 8, `<p class="keywords-block">${escapeHtml(text)}</p>`, text, 'Copy', 'keywords', projectId);
}


// ─── Section Builder ──────────────────────────────────────────────────────────

function createSection(title, number, contentHtml, copyText, copyLabel, sectionKey, projectId, extraBadgeHtml = '') {
    const section = document.createElement('div');
    section.className = 'output-section';
    section.id = `section-${sectionKey}`;

    const actions = [];
    if (copyText) {
        actions.push(`<button class="copy-btn" data-action="copy" data-copy-id="${storeText(copyText)}">${copyLabel || 'Copy'}</button>`);
    }
    if (projectId && sectionKey) {
        actions.push(`<button class="rewrite-btn" data-action="rewrite" data-key="${sectionKey}" data-project="${projectId}">✨ Rewrite</button>`);
    }

    const actionsHtml = actions.length > 0
        ? `<div class="section-actions">${actions.join('')}</div>`
        : '';

    section.innerHTML = `
        <div class="section-header">
            <h3 class="section-title">
                <span class="section-number">${String(number).padStart(2, '0')}</span>
                ${escapeHtml(title)}
                ${extraBadgeHtml}
            </h3>
            ${actionsHtml}
        </div>
        ${contentHtml}
    `;

    return section;
}


// ─── Section-by-Section Regeneration ──────────────────────────────────────────

async function handleRewrite(sectionKey, projectId) {
    const $section = document.getElementById(`section-${sectionKey}`);
    if (!$section) return;

    $section.classList.add('loading-state');
    hideError();

    try {
        const response = await apiFetch(`/regenerate/${projectId}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ section: sectionKey })
        });
        const data = await response.json();

        if (!response.ok) {
            showError(data.error || 'Failed to rewrite section. Please try again.');
            return;
        }

        const newVal = data[sectionKey];
        let replacementNode = null;

        if (sectionKey === 'hook') replacementNode = renderHook(newVal, projectId);
        else if (sectionKey === 'refined_script') replacementNode = renderRefinedScript(newVal, projectId);
        else if (sectionKey === 'shot_list') replacementNode = renderShotList(newVal, projectId);
        else if (sectionKey === 'onscreen_text') replacementNode = renderOnScreenText(newVal, projectId);
        else if (sectionKey === 'dialogue_notes') replacementNode = renderDialogueNotes(newVal, projectId);
        else if (sectionKey === 'captions') replacementNode = renderCaptions(newVal, projectId);
        else if (sectionKey === 'hashtags') replacementNode = renderHashtags(newVal, projectId);
        else if (sectionKey === 'keywords') replacementNode = renderKeywords(newVal, projectId);

        if (replacementNode) {
            $section.parentNode.replaceChild(replacementNode, $section);
        }
    } catch (err) {
        showError('Network error — failed to rewrite section.');
    } finally {
        $section.classList.remove('loading-state');
    }
}


// ─── Clipboard ────────────────────────────────────────────────────────────────

async function copyToClipboard(text, btn) {
    try {
        await navigator.clipboard.writeText(text);
        const original = btn.textContent;
        btn.textContent = 'Copied ✓';
        btn.classList.add('copied');
        setTimeout(() => {
            btn.textContent = original;
            btn.classList.remove('copied');
        }, 2000);
    } catch (err) {
        btn.textContent = 'Failed';
        setTimeout(() => { btn.textContent = 'Copy'; }, 2000);
    }
}


// ─── History ──────────────────────────────────────────────────────────────────

async function fetchHistory() {
    $historyContent.innerHTML = '<p style="text-align:center;color:var(--text-faint);padding:2rem 0;">Loading...</p>';
    try {
        const response = await apiFetch('/history');
        const projects = await response.json();

        if (projects.length === 0) {
            $historyContent.innerHTML = `
                <div class="history-empty">
                    <p style="color: var(--text-muted); margin-bottom: 2rem;">No scripts saved yet.</p>
                    <a href="#" data-action="show-generator">Go create something ✨</a>
                </div>
            `;
            return;
        }

        $historyContent.innerHTML = `<div class="history-grid">${projects.map(p => `
                <div class="history-card" id="history-card-${p.id}" data-action="fetch-project" data-id="${p.id}">
                    <div class="history-card-title">${escapeHtml(p.title)}</div>
                    <div class="history-card-vibes">
                        <span class="history-card-vibe history-card-tag">${escapeHtml(p.platform || 'Instagram Reels')}</span>
                        <span class="history-card-vibe history-card-tag">${escapeHtml(p.language || 'English')}</span>
                        ${p.vibes.map(v => `<span class="history-card-vibe">${escapeHtml(v)}</span>`).join('')}
                    </div>
                    <div class="history-card-meta">
                        <span>${formatDate(p.created_at)}</span>
                        <button class="history-card-delete" data-action="delete-project" data-id="${p.id}" title="Delete Script">✕</button>
                    </div>
                </div>
            `).join('')
            }</div>`;

    } catch (err) {
        $historyContent.innerHTML = '<p style="color: var(--text-muted); text-align: center; padding: 2rem;">Failed to load history.</p>';
    }
}

async function deleteProject(event, projectId) {
    // Prevent the card's onclick (fetchProject) from firing
    event.stopPropagation();

    const $card = document.getElementById(`history-card-${projectId}`);
    if (!$card) return;

    // Animate out first
    $card.classList.add('deleting');

    try {
        const response = await apiFetch(`/project/${projectId}`, { method: 'DELETE' });
        if (!response.ok && response.status !== 204) {
            // If failed, reverse animation
            $card.classList.remove('deleting');
            showError('Failed to delete project. Please try again.');
            return;
        }

        // Remove from DOM after animation completes
        setTimeout(() => {
            $card.remove();
            // Check if grid is now empty
            const grid = document.querySelector('.history-grid');
            if (grid && grid.children.length === 0) {
                $historyContent.innerHTML = `
                    <div class="history-empty">
                        <p style="color: var(--text-muted); margin-bottom: 2rem;">No scripts saved yet.</p>
                        <a href="#" data-action="show-generator">Go create something ✨</a>
                    </div>
                `;
            }
        }, 380);
    } catch (err) {
        $card.classList.remove('deleting');
        showError('Network error — failed to delete project.');
    }
}

async function fetchProject(id) {
    try {
        const response = await apiFetch(`/project/${id}`);
        if (!response.ok) {
            $historyContent.innerHTML = '<p style="color: var(--text-muted); text-align: center;">Project not found.</p>';
            return;
        }

        const project = await response.json();

        const safeArray = (data) => {
            if (!data) return [];
            if (Array.isArray(data)) return data;
            if (typeof data === 'string') {
                try {
                    const parsed = JSON.parse(data);
                    return Array.isArray(parsed) ? parsed : [];
                } catch (e) {
                    return [];
                }
            }
            return [];
        };

        $historyContent.innerHTML = `
            <a href="#" class="back-link" data-action="fetch-history">← Back to History</a>
            <h2 class="detail-title stagger-1">${escapeHtml(project.title)}</h2>
            <div class="detail-meta">
                ${formatDate(project.created_at)}
                <span class="detail-meta-vibes">
                    <span class="history-card-vibe history-card-tag">${escapeHtml(project.platform || 'Instagram Reels')}</span>
                    <span class="history-card-vibe history-card-tag">${escapeHtml(project.language || 'English')}</span>
                    ${safeArray(project.vibes).map(v => `<span class="history-card-vibe">${escapeHtml(v)}</span>`).join('')}
                </span>
            </div>
            <div id="detail-output" class="output-area visible"></div>
        `;

        const $detailOutput = document.getElementById('detail-output');
        const outputData = {
            hook: project.hook,
            refined_script: project.refined,
            shot_list: safeArray(project.shot_list),
            onscreen_text: safeArray(project.onscreen),
            dialogue_notes: safeArray(project.dialogue),
            captions: safeArray(project.captions),
            hashtags: safeArray(project.hashtags),
            keywords: safeArray(project.keywords),
        };

        $detailOutput.innerHTML = '';
        const sections = [
            renderHook(outputData.hook, project.id),
            renderRefinedScript(outputData.refined_script, project.id),
            renderShotList(outputData.shot_list, project.id),
            renderOnScreenText(outputData.onscreen_text, project.id),
            renderDialogueNotes(outputData.dialogue_notes, project.id),
            renderCaptions(outputData.captions, project.id),
            renderHashtags(outputData.hashtags, project.id),
            renderKeywords(outputData.keywords, project.id),
        ];
        sections.forEach((section, i) => {
            section.classList.add(`stagger-${i + 1}`);
            $detailOutput.appendChild(section);
        });

    } catch (err) {
        $historyContent.innerHTML = '<p style="color: var(--text-muted); text-align: center;">Failed to load project.</p>';
    }
}


// ─── Utilities ────────────────────────────────────────────────────────────────

function escapeHtml(str) {
    if (str == null) return '';
    str = String(str);
    if (str === '[object Object]') {
        try { str = JSON.stringify(str); } catch(e) {}
    }
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}

let textStore = new Map();
function storeText(text) {
    if (text == null) text = '';
    text = String(text);
    if (text === '[object Object]') {
        try { text = JSON.stringify(text); } catch(e) {}
    }
    const id = `text_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    textStore.set(id, text);
    return id;
}

function formatDate(dateStr) {
    if (!dateStr) return '';
    try {
        let parseStr = dateStr;
        // If the date string doesn't have a timezone indicator (Z or +/- offset), append Z to treat as UTC
        if (!parseStr.endsWith('Z') && !parseStr.match(/[\+\-]\d{2}:?\d{2}$/)) {
            parseStr += 'Z';
        }
        const date = new Date(parseStr);
        if (isNaN(date.getTime())) return 'Invalid Date';

        const now = new Date();
        const diffMs = now - date;
        const diffMins = Math.floor(diffMs / 60000);
        const diffHours = Math.floor(diffMs / 3600000);
        const diffDays = Math.floor(diffMs / 86400000);

        if (diffMins < 1) return 'Just now';
        if (diffMins < 60) return `${diffMins}m ago`;
        if (diffHours < 24) return `${diffHours}h ago`;
        if (diffDays < 7) return `${diffDays}d ago`;

        return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    } catch (e) {
        return dateStr;
    }
}


// ─── Init ─────────────────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', async () => {
    // ─── Theme Management ────────────────────────────────────────────────────────
    const $themeToggle = document.getElementById('theme-toggle');
    const $themeIconSun = document.getElementById('theme-icon-sun');
    const $themeIconMoon = document.getElementById('theme-icon-moon');

    const savedTheme = localStorage.getItem('creator-theme');
    const prefersLight = window.matchMedia('(prefers-color-scheme: light)').matches;
    let isLightMode = savedTheme === 'light' || (!savedTheme && prefersLight);

    function applyTheme() {
        if (isLightMode) {
            document.documentElement.setAttribute('data-theme', 'light');
            $themeIconSun.classList.add('hidden');
            $themeIconMoon.classList.remove('hidden');
        } else {
            document.documentElement.removeAttribute('data-theme');
            $themeIconMoon.classList.add('hidden');
            $themeIconSun.classList.remove('hidden');
        }
    }

    // Apply initially
    applyTheme();

    if ($themeToggle) {
        $themeToggle.addEventListener('click', () => {
            isLightMode = !isLightMode;
            localStorage.setItem('creator-theme', isLightMode ? 'light' : 'dark');
            applyTheme();
        });
    }

    // Register Navigation Event Listeners
    const $navCreate = document.getElementById('nav-create');
    const $navHistory = document.getElementById('nav-history');
    const $navSignout = document.getElementById('nav-signout');

    if ($navHome) {
        $navHome.addEventListener('click', (e) => {
            e.preventDefault();
            showHome();
        });
    }
    if ($navCreate) {
        $navCreate.addEventListener('click', (e) => {
            e.preventDefault();
            showGenerator();
        });
    }
    if ($navHistory) {
        $navHistory.addEventListener('click', (e) => {
            e.preventDefault();
            showHistory();
        });
    }
    if ($navSignin) {
        $navSignin.addEventListener('click', (e) => {
            e.preventDefault();
            window.location.hash = '#/signin';
        });
    }
    const $navSignup = document.getElementById('nav-signup');
    if ($navSignup) {
        $navSignup.addEventListener('click', (e) => {
            e.preventDefault();
            window.location.hash = '#/signup';
        });
    }
    if ($heroGetStarted) {
        $heroGetStarted.addEventListener('click', (e) => {
            e.preventDefault();
            if (!isAuthEnabled || (clerkClient && clerkClient.user)) {
                showGenerator();
            } else {
                window.location.hash = '#/signup';
            }
        });
    }

    // Listen to hash changes for routing
    window.addEventListener('hashchange', handleRouting);
    if ($navSignout) {
        $navSignout.addEventListener('click', (e) => {
            e.preventDefault();
            handleSignOut();
        });
    }

    // Register Vibe Pills Click Listeners
    document.querySelectorAll('.vibe-pill').forEach(pill => {
        pill.addEventListener('click', () => toggleVibe(pill));
    });

    // Register Input Listeners
    if ($customVibeInput) {
        $customVibeInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                if (!$generateBtn.disabled) {
                    handleGenerate();
                }
            }
        });
        $customVibeInput.addEventListener('input', () => updateGenerateButton());
    }
    if ($scriptInput) {
        $scriptInput.addEventListener('input', () => updateGenerateButton());
    }

    // Register Generate Button Click Listener
    if ($generateBtn) {
        $generateBtn.addEventListener('click', () => handleGenerate());
    }

    // Register Form Submit Event Listeners
    const $profileForm = document.getElementById('profile-form');
    if ($profileForm) {
        $profileForm.addEventListener('submit', (e) => handleProfileSubmit(e));
    }

    updateGenerateButton();
    await initAuth();

    // ─── Global Event Delegation for Dynamic Elements ─────────────
    document.body.addEventListener('click', (e) => {
        const target = e.target.closest('[data-action]');
        if (!target) return;

        const action = target.getAttribute('data-action');

        if (action === 'copy') {
            const copyId = target.getAttribute('data-copy-id');
            const text = textStore.get(copyId);
            if (text != null) copyToClipboard(text, target);
        } else if (action === 'rewrite') {
            const key = target.getAttribute('data-key');
            const pid = target.getAttribute('data-project');
            handleRewrite(key, pid);
        } else if (action === 'show-generator') {
            e.preventDefault();
            showGenerator();
        } else if (action === 'fetch-project') {
            const id = target.getAttribute('data-id');
            fetchProject(id);
        } else if (action === 'delete-project') {
            e.preventDefault();
            e.stopPropagation();
            const id = target.getAttribute('data-id');
            deleteProject(e, id);
        } else if (action === 'fetch-history') {
            e.preventDefault();
            fetchHistory();
        }
    });
});
