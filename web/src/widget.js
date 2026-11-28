/*
	widget.js
	---------

	OBS widget entry (web/widget.html).
*/

import { createApp } from 'vue';
import WidgetApp from './widget/WidgetApp.vue';
import './styles/fonts.css';
import './styles/base.css';
import './widget/widget-page.css';

createApp(WidgetApp).mount('#widget');
