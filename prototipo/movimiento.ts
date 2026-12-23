// Respeta la preferencia del sistema de reducir animaciones, pero deja activarlas con un botón visible.
const button=document.getElementById('motion') as HTMLButtonElement
export const motion={on:!matchMedia('(prefers-reduced-motion:reduce)').matches}
const label=()=>{button.textContent=motion.on?'Pausar movimiento':'Activar movimiento';button.setAttribute('aria-pressed',String(motion.on))}
button.onclick=()=>{motion.on=!motion.on;label();dispatchEvent(new Event('motion'))}
label()
