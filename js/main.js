/**
 * Site script: scroll animations and icons for the pages that use them
 * (resume, contact). Navigation and footer are rendered by the Jekyll layout.
 */
document.addEventListener('DOMContentLoaded', () => {
  if (typeof AOS !== 'undefined') {
    AOS.init({
      duration: 800,
      easing: 'ease-out-cubic',
      once: true,
      offset: 50
    });
  }

  if (typeof lucide !== 'undefined') {
    lucide.createIcons();
  }
});
