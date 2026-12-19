<script lang="ts">
  import { fly } from "svelte/transition";
  import { cubicOut } from "svelte/easing";
  import SiteHeader from "./components/SiteHeader.svelte";
  import SiteFooter from "./components/SiteFooter.svelte";
  import HomePage from "./pages/HomePage.svelte";
  import TimetablePage from "./pages/TimetablePage.svelte";
  import NotFoundPage from "./pages/NotFoundPage.svelte";
  import { router } from "./lib/router.svelte";
</script>

<div class="min-h-screen flex flex-col">
  <SiteHeader />

  <main class="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
    {#key router.routeKey}
      <div in:fly={{ y: 12, duration: 260, easing: cubicOut }}>
        {#if router.current.page === "home"}
          <HomePage
            initialCourse={router.current.course}
            initialSubjects={router.current.subjects}
          />
        {:else if router.current.page === "timetable"}
          <TimetablePage />
        {:else}
          <NotFoundPage />
        {/if}
      </div>
    {/key}
  </main>

  <SiteFooter />
</div>
