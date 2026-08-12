import './css/styles.css';
import { renderSnapshots } from './pages/snapshots';

async function render() {
  const header = document.getElementById('main-header')!;
  const content = document.getElementById('main-content')!;

  // Minimal header, just the container for layout consistency if needed
  header.innerHTML = `
    <div class="site-header" style="justify-content: flex-end;">
      <div style="display: flex; align-items: center; gap: 12px;">
      </div>
    </div>
  `;

  content.innerHTML = renderSnapshots();
}

render();
