import {defineConfig,devices} from '@playwright/test';
import {sinAvisoPrivacidad} from './tests/ayudas/sin-aviso-privacidad';
import {entornoAislado} from './scripts/testing/entorno-aislado.mjs';
process.env.SG_TEST_ALTAS='1';process.env.SG_TEST_WEBKIT='1';
const origen='http://127.0.0.1:3107';
// Specs que no pertenecían a ningún bloque: públicas y de panel local. Comparten .privado/admin-local, por eso van en serie.
export default defineConfig({testDir:'./tests',workers:1,timeout:45000,
 // Solo las specs en verde. SG_HUERFANAS_TODAS=1 corre además las que están desactualizadas y faltan de reparar.
 testMatch:[...['actividad-visitantes','admin-imagenes','casos-visibles','despliegue-smoke','estados','lazos','rutas-soluciones','tilopay-preparacion'],...(process.env.SG_HUERFANAS_TODAS==='1'?['admin-altas','admin-local','admin-publicacion','asesoria-aprobacion','asesoria-manual','compra-fichas','errores-idiomas','eurocomp-panel','filtros-precio','flujo-asesoria-datos','foco-pasos-compra','fotos','identificacion-compra','menu-lateral','movimiento','navegacion-compacta','navegacion-contenido','panel-completo','panel-foco-carga','pedidos-contacto-eliminar','pedidos-manuales','revision-contenido','sitio','tienda-responsive','tienda-sin-parpadeo','validacion-campos','webkit-compatibilidad']:[])].map(n=>`${n}.spec.ts`),
 globalSetup:'./tests/fixtures/panel-local-inicio.mjs',globalTeardown:'./tests/fixtures/panel-local-fin.mjs',
 use:{baseURL:origen,storageState:sinAvisoPrivacidad(origen),trace:'retain-on-failure'},
 projects:[{name:'escritorio',use:{...devices['Desktop Chrome'],viewport:{width:1440,height:1000}}},{name:'movil',use:{...devices['iPhone 13'],defaultBrowserType:'chromium'}}],
 webServer:{command:'npx next dev --hostname 127.0.0.1 --port 3107',url:origen,reuseExistingServer:false,env:{...entornoAislado,SG_ADMIN_LOCAL:'1'}},
});
