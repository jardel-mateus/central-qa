
document.addEventListener('DOMContentLoaded',()=>{
  const hora=document.createElement('div');
  hora.className='text-xs text-slate-400 absolute right-3 top-3';
  document.body.appendChild(hora);
  setInterval(()=>hora.textContent=new Date().toLocaleTimeString('pt-BR',{hour12:false}),1000);
});
