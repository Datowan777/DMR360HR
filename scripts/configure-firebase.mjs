import { writeFile } from 'node:fs/promises';

const configuredTarget = process.env.CONTEXT === 'production' ? 'production' : (process.env.DMR_HR_DEPLOY_ENV ?? 'uat');
const isAnotherPreview = process.env.CONTEXT === 'deploy-preview' && process.env.REVIEW_ID !== '2';
const target = isAnotherPreview ? 'uat' : configuredTarget;
if (target !== 'uat' && target !== 'production') throw new Error('DMR_HR_DEPLOY_ENV must be uat or production.');

if (target === 'production') {
  const apiKey = process.env.DMR_HR_PRODUCTION_WEB_API_KEY?.trim();
  if (!apiKey || !/^AIza[\w-]{35}$/.test(apiKey)) throw new Error('Production Firebase web API key is missing or invalid.');
  await writeFile('public/firebase-uat-config.json', JSON.stringify({
    projectId: 'dmr360-hr-production',
    apiKey
  }) + '\n');
}
