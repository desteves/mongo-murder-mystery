<template>
  <section class="not-found" aria-labelledby="not-found-title">
    <h2 id="not-found-title" class="item-title">Page not found</h2>
    <p>There is no page at this address. The case files are here:</p>
    <p>
      <RouterLink to="/">Home</RouterLink> ·
      <RouterLink to="/walkthrough">Walkthrough</RouterLink> ·
      <RouterLink to="/ai">AI Track</RouterLink> ·
      <RouterLink to="/about">About</RouterLink>
    </p>
  </section>
</template>

<script setup>
import { RouterLink } from 'vue-router'
</script>
