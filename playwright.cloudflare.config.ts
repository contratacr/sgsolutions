import {defineConfig,devices} from '@playwright/test';
// La aplicación real sobre BaseSG local, sin servicios externos. Un solo servidor; ver scripts/testing/cloudflare/local.mjs.
export default defineConfig({
 testDir:'./tests/cloudflare',workers:2,fullyParallel:true,reporter:'list',timeout:60_000,expect:{timeout:10_000},
 use:{baseURL:'http://127.0.0.1:3107',trace:'retain-on-failure'},
 projects:[
  {name:'escritorio',testIgnore:/(panel|importacion)\.spec/,use:{...devices['Desktop Chrome'],viewport:{width:1440,height:1000}}},
  {name:'movil',testIgnore:/(panel|importacion)\.spec/,use:{...devices['iPhone 13'],defaultBrowserType:'chromium'}},
  // Edita el catálogo y el contenido: una compra simultánea cambia las existencias y el editor avisa, con razón, de un conflicto.
  {name:'panel',testMatch:/panel\.spec/,dependencies:['escritorio','movil'],use:{...devices['Desktop Chrome'],viewport:{width:1440,height:1000}}},
  // Mientras dura, la base rechaza a todos: siempre al final.
  {name:'importacion',testMatch:/importacion\.spec/,dependencies:['panel'],use:{...devices['Desktop Chrome']}}
 ],
 webServer:{command:`node --import tsx scripts/testing/cloudflare/local.mjs${process.env.SG_SIN_COMPILAR==='1'?' --sin-compilar':''}`,url:'http://127.0.0.1:3107/api/catalogo?q=QA',reuseExistingServer:!process.env.CI,timeout:300_000,gracefulShutdown:{signal:'SIGTERM',timeout:10_000}}
});
