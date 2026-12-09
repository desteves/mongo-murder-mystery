import { createRouter, createWebHistory } from 'vue-router'
import HomeView from '../views/HomeView.vue'
import { applyHead, normalizeRoute } from '../lib/seo.js'
import { initialOpen, dockedNow, DOCK_CLASS } from '../lib/agentDock.js'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/',
      name: 'home',
      component: HomeView,
    },
    {
      path: '/walkthrough',
      name: 'Walkthrough',
      // route level code-splitting
      // this generates a separate chunk (About.[hash].js) for this route
      // which is lazy-loaded when the route is visited.
      component: () => import('../views/WalkthroughView.vue'),
    },
    {
      path: '/about',
      name: 'About',
      component: () => import('../views/AboutView.vue'),
    },
    {
      path: '/ai',
      name: 'AI Track',
      component: () => import('../views/AiView.vue'),
    },
    {
      // Anything else is a real "not found" page (noindex). nginx answers these paths with status 404 and this same app shell.
      path: '/:pathMatch(.*)*',
      name: 'NotFound',
      component: () => import('../views/NotFoundView.vue'),
    },
  ],
  scrollBehavior(to) {
    if (to.hash) {
      return {
        el: to.hash,
        behavior: 'smooth',
      }
    }
    return {
      top: 0,
      behavior: 'smooth',
    };
  }
})

// Keep title, description, canonical, Open Graph and JSON-LD in step with the route (the build already ships them per route).
router.afterEach((to) => {
  applyHead(to.name === 'NotFound' ? null : normalizeRoute(to.path))
})

// Reserve the case log's dock before the AI Track renders, so the page is laid out beside it from the first paint (no shift).
router.beforeResolve((to) => {
  if (to.path === '/ai' && dockedNow(initialOpen())) document.body.classList.add(DOCK_CLASS)
})

export default router
