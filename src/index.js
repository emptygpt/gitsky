import { openRepo, readHistory } from './git.js';
import { buildModel } from './model.js';
import { layout } from './layout.js';
import { placeLabels } from './labels.js';
import { renderSvg } from './svg.js';
import { renderHtml } from './html.js';

export { check } from './check.js';
export { openRepo, readHistory, buildModel, layout, placeLabels, renderSvg, renderHtml };

/** Read a repository (folder, owner/repo or git URL) and return its map, ready to render. */
export async function chart(target = '.', options = {}) {
  const repo = openRepo(target);
  try {
    const history = await readHistory(repo.dir, { ...options, name: options.name ?? repo.name });
    const model = layout(buildModel(history));
    const labels = placeLabels(model);
    return {
      model,
      dir: repo.name ? null : repo.dir,
      shallow: history.shallow,
      svg: (o) => renderSvg(model, labels, o),
      html: (o) => renderHtml(model, labels, o),
    };
  } finally {
    repo.cleanup();
  }
}
