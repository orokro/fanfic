<!--
	NotFound.vue
	------------

	Any unknown path.
-->
<template>
	<div class="card tape notice">
		<h2>🗺️ Lost the plot</h2>
		<p>There's nothing at this address.</p>
		<RouterLink to="/" class="btn primary">Back to the start</RouterLink>
	</div>
</template>

<style scoped>
.notice {
	max-width: 420px;
	margin: 3rem auto;
	text-align: center;
}
</style>
