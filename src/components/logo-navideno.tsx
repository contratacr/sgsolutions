import {navidadActiva} from '@/lib/navidad';
/** Gorro de Santa decorativo sobre la esquina del logo. No toca los archivos del logo y se apaga fuera de temporada. */
export function LogoNavideno({children}:{children:React.ReactNode}){
 if(!navidadActiva())return <>{children}</>;
 return <span className="logo-navideno">{children}<svg className="gorro-navideno" viewBox="0 0 100 92" aria-hidden="true" focusable="false" data-gorro-navideno="">
  <path d="M14 70C16 34 40 8 74 12c-8 6-9 14-6 22 3 10 12 18 18 36z" fill="#d7182a"/>
  <path d="M30 40C36 26 50 16 66 14c-6 6-7 12-5 18-14 0-24 4-31 8z" fill="#ef4a52" opacity=".55"/>
  <path d="M8 68c2-8 10-12 20-12l64 4c6 1 9 8 6 14-2 6-8 8-14 8L22 82C12 82 6 76 8 68z" fill="#fff"/>
  <path d="M10 70c1-5 6-8 12-8" fill="none" stroke="#cfd9e2" strokeWidth="2" strokeLinecap="round"/>
  <circle cx="80" cy="14" r="11" fill="#fff"/><circle cx="76" cy="11" r="4" fill="#e9eef3"/>
 </svg></span>;
}
