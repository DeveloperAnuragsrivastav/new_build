import express from 'express';
import { Readable } from 'stream';

const router = express.Router();
const REPO_OWNER = 'DeveloperAnuragsrivastav';
const REPO_NAME = 'backend_central_api';

// GET /updater/latest
router.get('/latest', async (req, res) => {
  const token = process.env.GITHUB_PAT;
  if (!token) {
    return res.status(500).json({ error: 'GITHUB_PAT not configured on server' });
  }

  try {
    // 1. Get the latest release from GitHub API
    const releaseRes = await fetch(`https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/releases/latest`, {
      headers: {
        'Authorization': `Bearer ${token}`,
        'Accept': 'application/vnd.github.v3+json'
      }
    });

    if (!releaseRes.ok) {
      throw new Error(`GitHub API returned ${releaseRes.status} ${releaseRes.statusText}`);
    }

    const release = await releaseRes.json();
    
    // 2. Find the latest.json asset
    const latestJsonAsset = release.assets.find(a => a.name === 'latest.json');
    if (!latestJsonAsset) {
      return res.status(404).json({ error: 'latest.json not found in the latest release' });
    }

    // 3. Download the latest.json content
    const jsonRes = await fetch(latestJsonAsset.url, {
      headers: {
        'Authorization': `Bearer ${token}`,
        'Accept': 'application/octet-stream'
      }
    });

    if (!jsonRes.ok) {
      throw new Error(`Failed to fetch latest.json content: ${jsonRes.status}`);
    }

    const latestData = await jsonRes.json();

    // 4. Modify the URLs in latest.json to point to our proxy
    const baseUrl = `${req.protocol}://${req.get('host')}`;
    
    if (latestData.platforms) {
      for (const [platformName, platformInfo] of Object.entries(latestData.platforms)) {
        if (platformInfo.url) {
          // Extract the filename from the original GitHub URL
          const urlParts = platformInfo.url.split('/');
          const filename = urlParts[urlParts.length - 1];
          
          // Find the corresponding asset in the release
          const targetAsset = release.assets.find(a => a.name === filename);
          
          if (targetAsset) {
            // Replace with our proxy URL
            platformInfo.url = `${baseUrl}/updater/download/${targetAsset.id}`;
          }
        }
      }
    }

    res.json(latestData);
  } catch (err) {
    console.error('Updater Error:', err);
    res.status(500).json({ error: err.message });
  }
});

// GET /updater/download/:assetId
router.get('/download/:assetId', async (req, res) => {
  const token = process.env.GITHUB_PAT;
  if (!token) {
    return res.status(500).send('GITHUB_PAT not configured');
  }

  try {
    const assetId = req.params.assetId;
    const downloadUrl = `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/releases/assets/${assetId}`;

    const assetRes = await fetch(downloadUrl, {
      headers: {
        'Authorization': `Bearer ${token}`,
        'Accept': 'application/octet-stream'
      },
      redirect: 'manual' // We need to intercept the 302 redirect from GitHub
    });

    // GitHub API returns a 302 redirect to an AWS S3 URL with a short-lived token
    if (assetRes.status === 302 && assetRes.headers.get('location')) {
      const s3Url = assetRes.headers.get('location');
      // Redirect the desktop app directly to the S3 bucket URL to download the file.
      // This is secure because the S3 URL contains a temporary token that expires quickly.
      return res.redirect(302, s3Url);
    }

    if (!assetRes.ok) {
      throw new Error(`GitHub API returned ${assetRes.status}`);
    }

    // Fallback: If it didn't redirect, pipe the response directly
    res.setHeader('Content-Type', assetRes.headers.get('content-type') || 'application/octet-stream');
    if (assetRes.body) {
      Readable.fromWeb(assetRes.body).pipe(res);
    } else {
      res.end();
    }
  } catch (err) {
    console.error('Download Error:', err);
    res.status(500).send('Failed to download asset: ' + err.message);
  }
});

export default router;
