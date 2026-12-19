<script lang="ts">
  import SiteHeader from "./components/SiteHeader.svelte";
  import SiteFooter from "./components/SiteFooter.svelte";
  import BackendPoolModal from "./components/BackendPoolModal.svelte";
  import HomePage from "./pages/HomePage.svelte";
  import TimetablePage from "./pages/TimetablePage.svelte";
  import HowToUsePage from "./pages/HowToUsePage.svelte";
  import NotFoundPage from "./pages/NotFoundPage.svelte";
  import { router } from "./lib/router.svelte";

  let poolModalOpen = $state(false);
</script>

<div class="min-h-screen flex flex-col">
  <SiteHeader onOpenPool={() => (poolModalOpen = true)} />

  <main class="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
    {#if router.current.page === "home"}
      <HomePage
        initialCourse={router.current.course}
        initialSubjects={router.current.subjects}
      />
    {:else if router.current.page === "timetable"}
      <TimetablePage />
    {:else if router.current.page === "how-to-use"}
      <HowToUsePage />
    {:else}
      <NotFoundPage />
    {/if}
  </main>

  <SiteFooter onOpenPool={() => (poolModalOpen = true)} />

  {#if poolModalOpen}
    <BackendPoolModal onClose={() => (poolModalOpen = false)} />
  {/if}
</div>
