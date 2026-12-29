/** SG_PAUSA=1: mantenimiento sin ventas ni cambios. El bloqueo está en pausa-web.ts (entrada del Worker) y en BaseSG, no aquí. */
export const enPausa=()=>process.env.SG_PAUSA==='1';
