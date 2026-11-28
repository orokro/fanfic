/*
	main.js
	-------

	Website entry: Vue app + router.
*/

import { createApp } from 'vue';
import { createRouter, createWebHistory } from 'vue-router';
import App from './App.vue';
import Landing from './pages/Landing.vue';
import './styles/fonts.css';
import './styles/base.css';

const router = createRouter({
	history: createWebHistory(),
	routes: [
		{ path: '/', component: Landing },
		{ path: '/r/:code', component: () => import('./pages/Room.vue'), props: true },
		{ path: '/s/:slug', component: () => import('./pages/StoryPage.vue'), props: true },
		{ path: '/:rest(.*)*', component: () => import('./pages/NotFound.vue') },
	],
	scrollBehavior: () => ({ top: 0 }),
});

createApp(App).use(router).mount('#app');
