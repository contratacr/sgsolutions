import {defineConfig,devices} from '@playwright/test';
import {sinAvisoPrivacidad} from './tests/ayudas/sin-aviso-privacidad';
import {entornoAislado} from './scripts/testing/entorno-aislado.mjs';
const origen='http://127.0.0.1:3160',fixture='http://127.0.0.1:3161';
// Cobertura de SEO técnico, textos, apariciones, esqueletos y enlace corto con servicios simulados.
export default defineConfig({testDir:'./tests',
 testMatch:['robots-sitemap.spec.ts','apariciones-casos.spec.ts','textos-completos.spec.ts','esqueletos-ruta.spec.ts','enlace-vista-previa.spec.ts','empresas-hojas.spec.ts','hallazgos.spec.ts'],
 workers:1,timeout:60000,globalSetup:'./tests/fixtures/contenido-inicio.mjs',globalTeardown:'./tests/fixtures/contenido-fin.mjs',
 use:{baseURL:origen,storageState:sinAvisoPrivacidad(origen),trace:'retain-on-failure'},
 projects:[{name:'escritorio',use:{...devices['Desktop Chrome']}},{name:'safari-movil',use:{...devices['iPhone 13']}}],
 webServer:[
  {command:'node tests/fixtures/auth-lento.mjs',url:fixture+'/auth/v1/settings'},
  {command:'npx next dev --hostname 127.0.0.1 --port 3160',url:origen,env:{...entornoAislado,SG_PRUEBAS_INTEGRACION:'1',SG_ADMIN_LOCAL:'1',SG_ADMIN_CONTENIDO_PRUEBAS:'1',CUENTAS_SUPABASE_URL:fixture,CUENTAS_SUPABASE_ANON_KEY:'fixture-anon'}},
 ]});
