(() => {
  const apiBase = String(window.API_BASE_URL || '/api').replace(/\/$/, '');
  const deviceKey = 'ark-trader-device-id';
  const deviceId = localStorage.getItem(deviceKey) || (() => { const value = `${crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`}-${navigator.userAgent}`; localStorage.setItem(deviceKey, value); return value; })();
  let loginShown = false;
  const showLogin = (message = '') => {
    if (loginShown || document.getElementById('authGate')) return;
    loginShown = true;
    const gate = document.createElement('section'); gate.id = 'authGate'; gate.className = 'auth-gate';
    gate.innerHTML = `<div class="auth-card"><div class="auth-mark">ARK TRADER</div><h1>Secure sign in</h1><p>Use your registered client ID and password to continue.</p><form id="authForm"><label>Client ID<input name="username" autocomplete="username" required></label><label class="auth-password-label">Password<div class="auth-password-row"><input name="password" type="password" autocomplete="current-password" required><button type="button" class="auth-show-password" aria-label="Show password">Show</button></div></label><button type="submit">Sign in</button><small id="authMessage">${message}</small></form></div>`;
    document.body.appendChild(gate);
    gate.querySelector('input').focus();
    gate.querySelector('.auth-show-password').addEventListener('click', event => { const input = gate.querySelector('input[name="password"]'); const visible = input.type === 'text'; input.type = visible ? 'password' : 'text'; event.currentTarget.textContent = visible ? 'Show' : 'Hide'; event.currentTarget.setAttribute('aria-label', visible ? 'Show password' : 'Hide password'); });
    gate.querySelector('form').addEventListener('submit', async event => {
      event.preventDefault(); const form = event.currentTarget; const button = form.querySelector('button'); button.disabled = true;
      try { await request('/auth/login', { method: 'POST', body: JSON.stringify({ username: form.username.value, password: form.password.value }) }); location.reload(); }
      catch (error) { gate.querySelector('#authMessage').textContent = error.message; button.disabled = false; }
    });
  };
  const request = async (path, options = {}) => {
    let response;
    try { response = await fetch(`${apiBase}${path}`, { credentials:'include', ...options, headers:{'Content-Type':'application/json','X-Device-ID':deviceId,...(options.headers||{})} }); }
    catch (_) { throw new Error('Unable to connect to server. Make sure the simulator is running.'); }
    const data = await response.json().catch(()=>({error:'The server returned an unreadable response.'}));
    if (!response.ok) { if (response.status === 401 && !path.startsWith('/auth/')) showLogin(data.error); throw new Error(data.error || `Request failed (${response.status}).`); }
    return data;
  };
  window.API = { get:(path)=>request(path), post:(path,body={})=>request(path,{method:'POST',body:JSON.stringify(body)}), put:(path,body={})=>request(path,{method:'PUT',body:JSON.stringify(body)}), delete:(path)=>request(path,{method:'DELETE'}), state:()=>request('/state'), positions:()=>request('/positions'), holdings:()=>request('/holdings'), report:()=>request('/reports/pnl') };
})();
