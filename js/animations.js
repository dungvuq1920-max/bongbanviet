// ========================================
// Animations & Interactions Module
// ========================================

// Intersection Observer for scroll reveals
const observerOptions = {
  root: null,
  threshold: 0.1,
  rootMargin: '0px 0px -50px 0px'
};

const revealObserver = new IntersectionObserver((entries) => {
  entries.forEach(entry => {
    if (entry.isIntersecting) {
      entry.target.classList.add('revealed');
      revealObserver.unobserve(entry.target);
    }
  });
}, observerOptions);

// Initialize scroll animations
export function initScrollAnimations() {
  const revealElements = document.querySelectorAll('.reveal-on-scroll');
  revealElements.forEach(el => revealObserver.observe(el));
}

// Page transition
export function pageTransition(href) {
  document.body.classList.add('page-transitioning');
  setTimeout(() => {
    window.location.href = href;
  }, 300);
}

// Smooth number counter animation
export function animateCounter(element, target, duration = 1000) {
  const start = 0;
  const increment = target / (duration / 16);
  let current = start;

  const timer = setInterval(() => {
    current += increment;
    if (current >= target) {
      element.textContent = Math.round(target);
      clearInterval(timer);
    } else {
      element.textContent = Math.round(current);
    }
  }, 16);
}

// Stagger animation for lists
export function staggerAnimation(elements, delay = 100) {
  elements.forEach((el, index) => {
    setTimeout(() => {
      el.classList.add('stagger-in');
    }, index * delay);
  });
}

// Loading state
export function showLoading(container) {
  container.classList.add('loading');
  const loader = document.createElement('div');
  loader.className = 'spinner';
  loader.innerHTML = '<div class="spinner-ring"></div>';
  container.appendChild(loader);
}

export function hideLoading(container) {
  container.classList.remove('loading');
  const loader = container.querySelector('.spinner');
  if (loader) loader.remove();
}

// Initialize on DOM ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initScrollAnimations);
} else {
  initScrollAnimations();
}
