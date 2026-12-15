import {getTranslations} from 'next-intl/server';
import {LogOut} from 'lucide-react';
import {cerrarSesion} from '@/app/acceso/acciones';

/** Account block of the administrative shell: who is signed in and sign-out, reachable from every module. */
export async function CuentaPanelAdmin({correo}:{correo?:string|null}){
 const t=await getTranslations('Panel'),a=await getTranslations('Acceso');
 return <div className="panel-nav-cuenta">{correo&&<p><span>{t('sesionIniciada')}</span><strong title={correo}>{correo}</strong></p>}<form action={cerrarSesion}><button className="panel-nav-salir"><LogOut size={16} aria-hidden="true"/>{a('salir')}</button></form></div>;
}
