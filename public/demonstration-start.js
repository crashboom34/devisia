document.getElementById('start').addEventListener('click', async () => {
  const button = document.getElementById('start');
  const status = document.getElementById('status');
  button.disabled = true;
  try {
    await navigator.serviceWorker.register('/demonstration-worker.js', {scope:'/'});
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve, {once:true}));
    }
    const user = {id:'11111111-1111-4111-8111-111111111111',role:'authenticated',aud:'authenticated',email:'artisan.qa@example.test',app_metadata:{},user_metadata:{}};
    const encode = o => btoa(JSON.stringify(o)).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
    const session = {access_token:[encode({alg:'none',typ:'JWT'}),encode({sub:user.id,role:user.role,aud:user.aud,exp:2147483647}),'fixture'].join('.'),refresh_token:'fixture-demo',expires_in:3600,expires_at:2147483647,token_type:'bearer',user};
    localStorage.setItem('sb-devizia-v12-auth-token',JSON.stringify(session));
    location.replace('/project/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
  } catch {
    status.textContent = 'Le navigateur n’a pas pu ouvrir la démonstration. La galerie et le PDF restent disponibles dans le rapport.';
    button.disabled = false;
  }
});
