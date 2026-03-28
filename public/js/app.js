/* ═══════════════════════════════════════════════════
   FreelancerHub - Shared JavaScript Utilities
   ═══════════════════════════════════════════════════ */

const API_BASE = '/api';

// ─── Auth / Token Management ───
function getToken() {
    return localStorage.getItem('fh_token');
}

function setToken(token) {
    localStorage.setItem('fh_token', token);
}

function removeToken() {
    localStorage.removeItem('fh_token');
    localStorage.removeItem('fh_user');
}

function getUser() {
    try {
        return JSON.parse(localStorage.getItem('fh_user'));
    } catch {
        return null;
    }
}

function setUser(user) {
    localStorage.setItem('fh_user', JSON.stringify(user));
}

function isLoggedIn() {
    return !!getToken();
}

function requireAuth() {
    if (!isLoggedIn()) {
        window.location.href = '/login.html';
        return false;
    }
    return true;
}

// ─── API Helper ───
async function apiFetch(endpoint, options = {}) {
    const token = getToken();
    const headers = {
        'Content-Type': 'application/json',
        ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
        ...options.headers
    };

    try {
        const resp = await fetch(`${API_BASE}${endpoint}`, {
            ...options,
            headers
        });

        const data = await resp.json();

        if (resp.status === 401) {
            removeToken();
            window.location.href = '/login.html';
            return null;
        }

        if (!resp.ok) {
            throw new Error(data.error || 'Something went wrong');
        }

        return data;
    } catch (error) {
        if (error.message === 'Failed to fetch') {
            showToast('Unable to connect to server. Please check your connection.', 'error');
        }
        throw error;
    }
}

// ─── Toast Notifications ───
function showToast(message, type = 'info') {
    let container = document.getElementById('toast-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'toast-container';
        container.className = 'toast-container';
        document.body.appendChild(container);
    }

    const icons = { success: '✅', error: '❌', info: 'ℹ️', warning: '⚠️' };
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.innerHTML = `<span>${icons[type] || 'ℹ️'}</span> ${message}`;

    container.appendChild(toast);

    toast.addEventListener('click', () => toast.remove());

    setTimeout(() => {
        toast.style.transition = 'opacity 0.3s ease';
        toast.style.opacity = '0';
        setTimeout(() => toast.remove(), 300);
    }, 4000);
}

// ─── Render Navbar ───
function renderNavbar() {
    const user = getUser();
    const navEl = document.getElementById('navbar');
    if (!navEl) return;

    const currentPage = window.location.pathname.split('/').pop() || 'index.html';

    if (user) {
        const initial = user.full_name ? user.full_name.charAt(0).toUpperCase() : '?';
        navEl.innerHTML = `
            <a href="/" class="navbar-brand">🚀 <span>FreelancerHub</span></a>
            <ul class="navbar-links" id="nav-links">
                <li><a href="/jobs.html" class="${currentPage === 'jobs.html' ? 'active' : ''}">🔍 Jobs</a></li>
                <li><a href="/dashboard.html" class="${currentPage === 'dashboard.html' ? 'active' : ''}">📊 Dashboard</a></li>
                <li><a href="/wallet.html" class="${currentPage === 'wallet.html' ? 'active' : ''}">💰 Wallet</a></li>
                <li><a href="/chat.html" class="${currentPage === 'chat.html' ? 'active' : ''}">💬 Chat <span class="nav-badge hidden" id="chat-badge">0</span></a></li>
                <li><a href="/notifications.html" class="${currentPage === 'notifications.html' ? 'active' : ''}">🔔 <span class="nav-badge hidden" id="notif-badge">0</span></a></li>
            </ul>
            <div class="navbar-right">
                <div class="nav-dropdown" id="user-dropdown">
                    <div class="nav-avatar" onclick="toggleDropdown()" id="nav-avatar">${initial}</div>
                    <div class="nav-dropdown-menu" id="dropdown-menu">
                        <div style="padding: 10px 14px; font-size: 0.85rem;">
                            <div style="font-weight: 600;">${user.full_name}</div>
                            <div style="color: var(--text-muted); font-size: 0.78rem;">${user.email}</div>
                            <span class="badge badge-${user.role === 'client' ? 'open' : 'in_progress'}" style="margin-top: 4px;">${user.role}</span>
                        </div>
                        <div class="nav-dropdown-divider"></div>
                        <a href="/profile.html">👤 Profile</a>
                        <a href="/dashboard.html">📊 Dashboard</a>
                        <a href="/wallet.html">💰 Wallet</a>
                        <div class="nav-dropdown-divider"></div>
                        <a href="#" onclick="logout(); return false;" style="color: var(--error);">🚪 Logout</a>
                    </div>
                </div>
                <button class="nav-toggle" onclick="toggleMobileNav()">☰</button>
            </div>`;
        fetchUnreadCounts();
    } else {
        navEl.innerHTML = `
            <a href="/" class="navbar-brand">🚀 <span>FreelancerHub</span></a>
            <ul class="navbar-links">
                <li><a href="/jobs.html">🔍 Browse Jobs</a></li>
            </ul>
            <div class="navbar-right">
                <a href="/login.html" class="btn btn-secondary btn-sm">Login</a>
                <a href="/register.html" class="btn btn-primary btn-sm">Sign Up</a>
                <button class="nav-toggle" onclick="toggleMobileNav()">☰</button>
            </div>`;
    }
}

function toggleDropdown() {
    const menu = document.getElementById('dropdown-menu');
    if (menu) menu.classList.toggle('show');
}

function toggleMobileNav() {
    const links = document.getElementById('nav-links');
    if (links) links.classList.toggle('show');
}

// Close dropdown on outside click
document.addEventListener('click', (e) => {
    const dropdown = document.getElementById('user-dropdown');
    if (dropdown && !dropdown.contains(e.target)) {
        const menu = document.getElementById('dropdown-menu');
        if (menu) menu.classList.remove('show');
    }
});

async function fetchUnreadCounts() {
    try {
        const [chatData, notifData] = await Promise.all([
            apiFetch('/chat/unread'),
            apiFetch('/notifications?unread_only=true&limit=1')
        ]);
        if (chatData && chatData.unread > 0) {
            const badge = document.getElementById('chat-badge');
            if (badge) { badge.textContent = chatData.unread; badge.classList.remove('hidden'); }
        }
        if (notifData && notifData.unread_total > 0) {
            const badge = document.getElementById('notif-badge');
            if (badge) { badge.textContent = notifData.unread_total; badge.classList.remove('hidden'); }
        }
    } catch (e) { /* ignore */ }
}

// ─── Logout ───
async function logout() {
    try {
        await apiFetch('/auth/logout', { method: 'POST' });
    } catch (e) { /* ignore */ }
    removeToken();
    window.location.href = '/';
}

// ─── Utility Functions ───
function timeAgo(dateStr) {
    const now = new Date();
    const date = new Date(dateStr);
    const diff = Math.floor((now - date) / 1000);

    if (diff < 60) return 'just now';
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    if (diff < 604800) return `${Math.floor(diff / 86400)}d ago`;
    return date.toLocaleDateString();
}

function formatBudget(min, max, type) {
    if (min === 0 && max === 0) return 'Negotiable';
    if (type === 'hourly') return `${min} - ${max} ETH/hr`;
    return `${min} - ${max} ETH`;
}

function getStatusIcon(status) {
    const icons = {
        open: '🟢', in_progress: '🔵', submitted: '🟡',
        completed: '✅', cancelled: '🔴', disputed: '⚠️',
        pending: '⏳', accepted: '✅', rejected: '❌'
    };
    return icons[status] || '📋';
}

function renderSkills(skills) {
    if (!skills || !Array.isArray(skills)) return '';
    return skills.map(s => `<span class="badge badge-skill">${s}</span>`).join('');
}

// ─── Shared Utility: escapeHtml ───
function escapeHtml(str) {
    if (!str) return '';
    const div = document.createElement('div');
    div.appendChild(document.createTextNode(str));
    return div.innerHTML;
}

// ─── Init ───
document.addEventListener('DOMContentLoaded', () => {
    renderNavbar();

    // Check verification status from URL
    const params = new URLSearchParams(window.location.search);
    const verified = params.get('verified');
    if (verified === 'success') showToast('Email verified successfully! 🎉', 'success');
    if (verified === 'expired') showToast('Verification link expired. Please request a new one.', 'error');
    if (verified === 'invalid') showToast('Invalid verification link.', 'error');
});

// ===== NEW UI HELPERS =====
function showToast(msg,type){var t=document.getElementById('toastContainer');if(!t)return;var d=document.createElement('div');d.className='toast toast-'+(type||'info');d.textContent=msg;d.onclick=function(){d.remove();};t.appendChild(d);setTimeout(function(){d.remove();},4000);}
function toggleDropdown(){var m=document.getElementById('navDropdown');if(m)m.classList.toggle('show');}
function toggleNav(){var l=document.getElementById('navLinks');if(l){l.style.display=l.style.display==='flex'?'none':'flex';}}
function closeModal(){document.querySelectorAll('.modal-overlay').forEach(function(m){m.classList.remove('show');});}
document.addEventListener('click',function(e){var d=document.getElementById('navDropdown');if(d&&d.classList.contains('show')&&!e.target.closest('.nav-dropdown')){d.classList.remove('show');}});
function updateNav(){var u=getUser();var login=document.getElementById('navLogin');var reg=document.getElementById('navRegister');var usr=document.getElementById('navUser');var av=document.getElementById('navAvatar');if(u){if(login)login.style.display='none';if(reg)reg.style.display='none';if(usr)usr.style.display='block';if(av)av.textContent=(u.name||u.email||'U').charAt(0).toUpperCase();}else{if(login)login.style.display='';if(reg)reg.style.display='';if(usr)usr.style.display='none';}}
function renderJobCard(j){return '<div class=job-card onclick= location.href=\/job-detail.html?id=+j._id+\><div class=job-card-header><div class=job-card-title>'+j.title+'</div><div class=job-card-budget>$'+j.budget+'</div></div><p class=job-card-description>'+j.description+'</p><div class=job-card-meta>'+(j.skills||[]).slice(0,4).map(function(s){return '<span class=badge badge-skill>'+s+'</span>';}).join('')+'</div><div class=job-card-footer><span>'+j.category+'</span><span class=badge badge-'+j.status+'>'+j.status+'</span></div></div>';}
function loadFeaturedJobs(){var el=document.getElementById('featuredJobs');if(!el)return;fetch('/api/jobs?limit=6').then(function(r){return r.json();}).then(function(d){var jobs=d.jobs||d||[];if(!jobs.length){el.innerHTML='<div class=empty-state><p>No jobs yet.</p></div>';return;}el.innerHTML=jobs.map(renderJobCard).join('');}).catch(function(){el.innerHTML='<div class=empty-state><p>Could not load jobs.</p></div>';});}
var allJobs=[];
function loadJobs(){var el=document.getElementById('jobsGrid');if(!el)return;fetch('/api/jobs').then(function(r){return r.json();}).then(function(d){allJobs=d.jobs||d||[];renderJobs(allJobs);}).catch(function(){el.innerHTML='<div class=empty-state><p>Could not load jobs.</p></div>';});}
function renderJobs(jobs){var el=document.getElementById('jobsGrid');if(!el)return;if(!jobs.length){el.innerHTML='<div class=empty-state><p>No jobs found.</p></div>';return;}el.innerHTML=jobs.map(renderJobCard).join('');}
function filterJobs(){var q=(document.getElementById('searchInput')||{}).value||'';var cat=(document.getElementById('categoryFilter')||{}).value||'';var filtered=allJobs.filter(function(j){var m=!q||j.title.toLowerCase().includes(q.toLowerCase());var c=!cat||j.category===cat;return m&&c;});renderJobs(filtered);}
function loadDashboard(){var u=getUser();if(!u){location.href='/login.html';return;}var w=document.getElementById('dashWelcome');if(w)w.textContent='Welcome back, '+(u.name||u.email)+'!';var pb=document.getElementById('postJobBtn');var fb=document.getElementById('findJobBtn');if(u.role==='client'&&pb)pb.style.display='';if(u.role==='freelancer'&&fb)fb.style.display='';var tc=document.getElementById('tabContent');if(tc)tc.innerHTML='<div class=empty-state><p>Your activity will appear here.</p></div>';}
function switchTab(tab,btn){document.querySelectorAll('.tab-btn').forEach(function(b){b.classList.remove('active');});if(btn)btn.classList.add('active');var tc=document.getElementById('tabContent');if(tc)tc.innerHTML='<div class=loading-overlay><div class=loading-spinner></div></div>';setTimeout(function(){if(tc)tc.innerHTML='<div class=empty-state><p>No '+tab+' yet.</p></div>';},500);}
function loadJobDetail(){var id=new URLSearchParams(location.search).get('id');if(!id)return;var el=document.getElementById('jobDetailContent');if(!el)return;fetch('/api/jobs/'+id).then(function(r){return r.json();}).then(function(j){el.innerHTML='<div class=job-detail-header><div class=job-detail-meta><span>'+j.category+'</span><span>$'+j.budget+'</span><span class=badge badge-'+j.status+'>'+j.status+'</span></div><h1 class=job-detail-title>'+j.title+'</h1></div><div class=job-detail-body><div class=job-detail-content><h3>Description</h3><p>'+j.description+'</p><h3>Skills</h3><div class=job-card-meta>'+(j.skills||[]).map(function(s){return '<span class=badge badge-skill>'+s+'</span>';}).join('')+'</div></div><div class=job-detail-sidebar><div class=sidebar-card><h3>Details</h3><div class=sidebar-info-row><span class=label>Budget</span><span class=value>$'+j.budget+'</span></div><div class=sidebar-info-row><span class=label>Deadline</span><span class=value>'+j.deadline+' days</span></div></div><button class=btn btn-primary btn-block onclick=openProposalModal()>Submit Proposal</button></div></div>';}).catch(function(){el.innerHTML='<div class=empty-state><p>Job not found.</p></div>';});}
function openProposalModal(){var m=document.getElementById('proposalModal');if(m)m.classList.add('show');}
function loadProfile(){var u=getUser();var el=document.getElementById('profileContent');if(!el)return;if(!u){el.innerHTML='<div class=empty-state><p>Please <a href=/login.html>sign in</a>.</p></div>';return;}el.innerHTML='<div class=profile-header><div class=profile-avatar-lg>'+(u.name||'U').charAt(0).toUpperCase()+'</div><div class=profile-info><div class=role>'+u.role+'</div><h1>'+u.name+'</h1><p class=bio>'+u.email+'</p></div></div><div class=profile-stats><div class=stat-card><div class=stat-value>0</div><div class=stat-label>Jobs</div></div><div class=stat-card><div class=stat-value>5.0</div><div class=stat-label>Rating</div></div><div class=stat-card><div class=stat-value></div><div class=stat-label>Earned</div></div></div>';}
function loadConversations(){var el=document.getElementById('conversationList');if(!el)return;var u=getUser();if(!u){el.innerHTML='<div class=empty-state><p>Please sign in.</p></div>';return;}fetch('/api/chat/conversations',{headers:{'Authorization':'Bearer '+(localStorage.getItem('token')||'')}}).then(function(r){return r.json();}).then(function(d){var convs=d.conversations||d||[];if(!convs.length){el.innerHTML='<div class=empty-state style=padding:20px><p>No conversations yet.</p></div>';return;}el.innerHTML=convs.map(function(c){var other=c.participants.find(function(p){return p._id!==u.id;})||{};return '<div class=conversation-item onclick=openConversation(''+c._id+'')><div class=conversation-avatar>'+(other.name||'U').charAt(0).toUpperCase()+'</div><div class=conversation-info><div class=conversation-name>'+other.name+'</div><div class=conversation-preview>'+(c.lastMessage||'No messages')+'</div></div></div>';}).join('');}).catch(function(){el.innerHTML='<div class=empty-state><p>Could not load.</p></div>';});}
function openConversation(id){var ci=document.getElementById('chatInputArea');if(ci)ci.style.display='flex';var msgs=document.getElementById('chatMessages');if(msgs)msgs.innerHTML='<div class=loading-overlay><div class=loading-spinner></div></div>';fetch('/api/chat/'+id+'/messages',{headers:{'Authorization':'Bearer '+(localStorage.getItem('token')||'')}}).then(function(r){return r.json();}).then(function(d){var ms=d.messages||d||[];var u=getUser();if(msgs)msgs.innerHTML=ms.map(function(m){var sent=m.sender===u.id||m.sender._id===u.id;return '<div class=message message-'+(sent?'sent':'received')+'><div class=message-text>'+m.content+'</div></div>';}).join('');}).catch(function(){if(msgs)msgs.innerHTML='<div class=empty-state><p>Could not load.</p></div>';});}
function handleMsgKey(e){if(e.key==='Enter')sendMessage();}
function sendMessage(){var inp=document.getElementById('messageInput');if(!inp||!inp.value.trim())return;inp.value='';}
function loadWallet(){var el=document.getElementById('txList');if(!el)return;fetch('/api/wallet',{headers:{'Authorization':'Bearer '+(localStorage.getItem('token')||'')}}).then(function(r){return r.json();}).then(function(d){var b=document.getElementById('walletBalance');if(b)b.textContent='$'+(d.balance||0).toFixed(2);var e=document.getElementById('walletEarned');if(e)e.textContent='$'+(d.totalEarned||0).toFixed(2);var p=document.getElementById('walletPending');if(p)p.textContent='$'+(d.pendingAmount||0).toFixed(2);var txs=d.transactions||[];if(!txs.length){el.innerHTML='<div class=empty-state><p>No transactions yet.</p></div>';return;}el.innerHTML=txs.map(function(t){return '<div class=sidebar-info-row><span class=label>'+t.type+'</span><span class=value>$'+t.amount+'</span></div>';}).join('');}).catch(function(){el.innerHTML='<div class=empty-state><p>Could not load wallet.</p></div>';});}
function withdrawFunds(){showToast('Withdrawal feature coming soon!','info');}
function loadNotifications(){var el=document.getElementById('notifList');if(!el)return;fetch('/api/notifications',{headers:{'Authorization':'Bearer '+(localStorage.getItem('token')||'')}}).then(function(r){return r.json();}).then(function(d){var ns=d.notifications||d||[];if(!ns.length){el.innerHTML='<div class=empty-state><p>No notifications yet.</p></div>';return;}el.innerHTML=ns.map(function(n){return '<div class=notification-item><div class=notification-icon>*</div><div><div class=notification-title>'+n.title+'</div><div class=notification-message>'+n.message+'</div></div></div>';}).join('');}).catch(function(){el.innerHTML='<div class=empty-state><p>Could not load.</p></div>';});}
function markAllRead(){showToast('All notifications marked as read','success');}
function filterNotifs(type,btn){document.querySelectorAll('.tab-btn').forEach(function(b){b.classList.remove('active');});if(btn)btn.classList.add('active');}
function requireAuth(){if(!getUser()){location.href='/login.html';}}
function postJob(data){var u=getUser();if(!u){location.href='/login.html';return;}fetch('/api/jobs',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+(localStorage.getItem('token')||'')},body:JSON.stringify(data)}).then(function(r){return r.json();}).then(function(d){if(d._id||d.job){showToast('Job posted!','success');setTimeout(function(){location.href='/dashboard.html';},1500);}else{showToast(d.message||'Failed','error');}}).catch(function(){showToast('Network error','error');});}
