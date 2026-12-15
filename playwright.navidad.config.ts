import {defineConfig} from '@playwright/test';
import base from './playwright.checkout-ui.config';
const servidor=Array.isArray(base.webServer)?base.webServer[0]:base.webServer;
export default defineConfig({...base,testMatch:['toque-navideno.spec.ts','tema-barra-estado.spec.ts'],use:{...base.use,baseURL:'http://127.0.0.1:3131'},webServer:{...servidor!,command:'npx next dev --hostname 127.0.0.1 --port 3131',url:'http://127.0.0.1:3131'}});
