import { createApp } from 'vue';
import { createVuetify } from 'vuetify';
import 'vuetify/styles';
import '@mdi/font/css/materialdesignicons.css';
import App from './App.vue';

const dark = new URLSearchParams(location.search).get('theme') === 'dark';
createApp(App)
  .use(createVuetify({ theme: { defaultTheme: dark ? 'dark' : 'light' } }))
  .mount('#app');
