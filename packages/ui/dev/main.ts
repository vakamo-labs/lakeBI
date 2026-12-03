import { createApp } from 'vue';
import { createVuetify } from 'vuetify';
import 'vuetify/styles';
import '@mdi/font/css/materialdesignicons.css';
import App from './App.vue';
import BuilderApp from './BuilderApp.vue';

const dark = new URLSearchParams(location.search).get('theme') === 'dark';
const page = new URLSearchParams(location.search).get('page');
createApp(page === 'model' || page === 'sql' || page === 'report' ? BuilderApp : App)
  .use(createVuetify({ theme: { defaultTheme: dark ? 'dark' : 'light' } }))
  .mount('#app');
