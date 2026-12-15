import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {eventoActividad,limpiarTermino,vinculoCuenta} from '../src/lib/actividad-modelo';
import es from '../messages/es.json';import en from '../messages/en.json';
const base={id:crypto.randomUUID(),sesion:crypto.randomUUID(),visitante:crypto.randomUUID(),tipo:'pagina',ruta:'/tienda',detalle:'',dispositivo:'movil',idioma:'es',campana:''};
test('el evento de actividad admite solo campos cerrados, sin identidad ni contenido libre',()=>{
 expect(eventoActividad.safeParse(base).success).toBe(true);
 expect(eventoActividad.safeParse({...base,tipo:'producto',ruta:'/tienda/lenovo-ideapad',detalle:'lenovo-ideapad'}).success).toBe(true);
 expect(eventoActividad.safeParse({...base,tipo:'busqueda',termino:'laptop lenovo',resultados:0}).success).toBe(true);
 for(const extra of [{correo:'a@b.co'},{usuario:crypto.randomUUID()},{nombre:'Ana'},{ip:'127.0.0.1'},{ruta:'/cuenta'},{ruta:'/panel/estadisticas'},{tipo:'scroll'},{tipo:'pedido'},{detalle:'con espacios'},{campana:'Con Mayusculas'},{termino:'laptop'},{resultados:3},{visitante:'no-uuid'}])expect(eventoActividad.safeParse({...base,...extra}).success,JSON.stringify(extra)).toBe(false);
 expect(eventoActividad.safeParse({...base,tipo:'busqueda',termino:'juan@correo.com'}).success).toBe(false);
 expect(eventoActividad.safeParse({...base,tipo:'busqueda',termino:'x'.repeat(61)}).success).toBe(false);
});
test('los términos de búsqueda se limitan y nunca guardan correos, números largos ni claves',()=>{
 expect(limpiarTermino('  Laptop   Lenovo\n')).toBe('Laptop Lenovo');
 expect(limpiarTermino('a'.repeat(100))).toHaveLength(60);
 for(const malo of ['ana@correo.com','4111 1111 1111 1111','8888-7777 12','mi contraseña es abc','clave 123','https://sitio.test/?t=1','   ',''])expect(limpiarTermino(malo),malo).toBeNull();
 expect(limpiarTermino('ssd 512gb 2400')).toBe('ssd 512gb 2400');
 expect(vinculoCuenta.safeParse({visitante:crypto.randomUUID(),usuario:crypto.randomUUID()}).success).toBe(false);
});
test('los textos de actividad existen en español e inglés y el aviso menciona la actividad',()=>{
 expect(Object.keys(es.Actividad).sort()).toEqual(Object.keys(en.Actividad).sort());
 expect(Object.keys(es.Actividad.tipos).sort()).toEqual(Object.keys(en.Actividad.tipos).sort());
 expect(es.Analitica.consentimiento).toContain('Usamos su actividad en el sitio para mejorar el servicio.');
 expect(en.Analitica.consentimiento).toContain('We use your activity on the site to improve the service.');
 expect(es.Analitica.privacidadDetalle).not.toContain('identificadores de visitante ni');
 expect(JSON.stringify(es.Actividad)).not.toMatch(/\btu\b|\btus\b|\bpuedes\b|\bvos\b/i);
});
test('el panel y las rutas de actividad exigen administrador y no leen cuentas en el registro anónimo',()=>{
 const anonimo=readFileSync('src/app/api/actividad/route.ts','utf8');
 expect(anonimo).not.toMatch(/crearClienteCuenta|auth\.getUser|perfiles/);expect(anonimo).toContain("request.headers.has('cookie')");expect(anonimo).toContain('permisoConteoValido');
 const migracion=readFileSync('supabase/migrations/20261214000100_actividad_por_visitante.sql','utf8');
 expect(migracion).toContain('revoke all on function public.registrar_actividad(jsonb) from public,anon,authenticated');
 expect((migracion.match(/if not public\.es_administrador_activo\(\) then raise exception 'forbidden'/g)??[]).length).toBe(3);
});
