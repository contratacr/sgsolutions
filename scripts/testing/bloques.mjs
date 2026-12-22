// Registro de pruebas aisladas. Diagnósticos reales de Meta y producción quedan fuera.
const sql=['eurocomp-publicacion','inventario-manual','favoritos-manuales','conciliacion-tarjeta','campanas-conversiones','mfa-administradores','estadisticas-panel','actividad-visitantes','favoritos-empresariales','referencias-pedidos','pedidos-archivo-express','archivo-panel','autogestion-cuenta','estado-entrega','eurocomp-manual','favoritos','perfiles-compra','popularidad-catalogo','popularidad-productos','seguridad-archivo','soporte-panel','usuarios-panel','filtro-usuarios'];
const integraciones=['eurocomp-publicacion','productos-manuales','ofertas-compra','compras-manuales','campanas-contrato','campanas-transporte','publicidad-cliente','recorrido-campanas','contactos-comerciales','conciliacion-tarjeta','plazo-correos','retiro-pago','catalogo-red','cache-ttl'];
export const bloques=[
 ['verificar',['npm','run','verificar']],
 ['inventario',['node','--test','tests/testing/inventario.test.mjs']],
 ['build',['npm','run','build']],
 ['campanas',['npx','playwright','test','--reporter=list,json,html','--config=playwright.campanas.config.ts']],
 ...sql.map(n=>['sql-'+n,['node',`tests/sql/${n}.mjs`]]),
 ...integraciones.map(n=>['integracion-'+n,['node','--conditions=react-server','--import','tsx',`tests/integracion/${n}.mts`]]),
 ...['imagenes-admin','catalogo-estable','cuenta-panel','eurocomp','disponibilidad','fondos','inicio-movil','modales','pedidos-propuesta','checkout-pasos','correos-diseno','mobile-preview','regresion','comprobantes','catalogo','tilopay-hosted','empresas-correo','entrega','confirmaciones','contenido','google','codigo','estadisticas','eurocomp-manual','soporte','conciliacion','privacidad','exclusion-admin','mfa-clientes','software','referencias','plazo-panel','publicas','frontend','compras-matriz','revision-tienda','qa','busqueda','carrito-navegacion','existencias-guardado','navidad','zoom-campos','huerfanas'].map(nombre=>[nombre,['npx','playwright','test','--reporter=list,json,html',`--config=playwright.${nombre}.config.ts`]]),
];
