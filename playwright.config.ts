import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
 testDir:'./tests/browser',workers:1,timeout:60000,
 use:{baseURL:process.env.E2E_BASE_URL||'http://127.0.0.1:3102',channel:'chrome',trace:'retain-on-failure',screenshot:'only-on-failure'},
 projects:[{name:'desktop',use:{...devices['Desktop Chrome'],viewport:{width:1440,height:1050}}}],
 webServer:process.env.E2E_BASE_URL?undefined:{command:'node tests/e2e-server.cjs',url:'http://127.0.0.1:3102',timeout:30000,reuseExistingServer:false},
});
