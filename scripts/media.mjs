// Optional maintenance command. Deployments serve the checked-in WebP files.
import { execFileSync } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import sharp from 'sharp';
import catalog from '../backend/catalog.json' with { type: 'json' };

const original = 'ac4d0770684c8bb2961c861fe3af3b721bcc3505';
const steam = 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/';
const media = new URL('../frontend/public/media/', import.meta.url);

function gallery(app, ...screenshots) {
  return screenshots.map((hash) => app + '/ss_' + hash + '.1920x1080.jpg');
}

// Each row lists a cover, a hero and three stills. Steam supplies missing
// images and alternative covers that fit the grid without overlaid text.
const images = {
  11: [
    '74Spe-_ulO4le5Ztg75rSjea.jpg',
    '74Spe-_ulO4le5Ztg75rSjea.jpg',
    'J1JVE2BedZxZb-nwx4QWY4o0.jpg',
    'ZzlrskVsW2Fjlf7di1ziqynk.jpg',
    'zQndgNLAZzJUOeV-6EP8Wux1.webp',
  ],
  13: [
    'frontend/src/images/gow.jpg',
    '17jVLpSODt9cGzMfhDaKQC-9.jpg',
    '-_5oTFreh0z_2uYc21GKPIVn.jpg',
    'wQ-H4vqYC1sd_MMWc5NXv2ow.jpg',
    'sgakm2qFJIemAmGBbd-wsO2Q.jpg',
  ],
  14: [
    '3RNcZmi3dFv1GcZBsRsWsjw6.jpg',
    'pNDT_aJafNw7aIrfJDMvHOGZ.jpg',
    'r-u36b9aCVS3keRlhEn3kKBI.jpg',
    'XaAvnU1yavNzGZ9L88wq6wa6.webp',
    'EAsKzr3mGrdUWxKTBezKErcD.webp',
  ],
  15: [
    '1237950/library_hero.jpg',
    ...gallery(1237950, '4d4265ec83814642cc303d5fe312da8cf6d6a80f'),
    '1eq1dS-tcJHtNa-ZT_Unx-2s.jpg',
    '2qh1M7dUUli_4Qn1TqGwZYQq.webp',
    'wGrpGhXOjsx8X4DrAOpItVO3.webp',
  ],
  16: [
    '315210/library_hero.jpg',
    'GdESMZNjMXNY03dz1HS_me0a.jpg',
    'Hgw1hctMrA_PCJOk0hp1F0E4.jpg',
    'IF6Oqo5KhPMHZX_yo7_JMXcY.jpg',
    ...gallery(315210, '2a0efefd5449c4048f5eca03f62d38069236e85f'),
  ],
  17: [
    'Io2e_U3JUXIKdJ_hGv7xmeIM.jpg',
    'AxcRmyuwvj8UtcPFSstc0OdE.jpg',
    'FS84GYElupRfEC7Oko_R5rkk.jpg',
    'QxqSN9KRO9N-MnbwVT8rlaC1.jpg',
    'j9L_RpKqoSJNXQUnMfSwPP9B.jpg',
  ],
  18: [
    'HtIFLiSLtIU28otJInVcgAFT.jpeg',
    'pueya9X3Kf5a4NF7cXvPFxlR.jpg',
    'ucmi8_BZEvlFSBtzf-Tv68D1.jpg',
    'sHXgnuc5vHyu3LByVkKlKvKe.jpg',
    'yDVk6_9eCI4zZxYZ3YDc-X-e.jpg',
  ],
  19: [
    'NRLsuoFNxwqAMjeY1xUikzU7.jpg',
    'z8znEIvGyFdSbj6gNpeWG3FI.jpg',
    'ZTkY9rdY4s7BahQgUABGjoHh.jpg',
    'U7qzHxj119nvSZBVmC9qUUYl.jpg',
    'mRGzeme28wnlNA1SreMSA_f5.jpg',
  ],
  20: [
    'QE6IH6OoGRbbHrPjniHIuZcA.jpg',
    '2FZiUbQ3lAjDeAm5yniY757Q.jpg',
    'f5R29r0cGIBdUO6wYRrvmdpc.webp',
    'fMhhcdl91dDINGQF1hyvoNdC.jpg',
    'G6whmAfZdCrWk7ft9C5NrMtP.jpg',
  ],
  21: [
    '2208920/library_hero.jpg',
    '2208920/library_hero.jpg',
    ...gallery(
      2208920,
      '103481084a59b34837113daf27c04679caf743f3',
      'c3bff917ead50268eb7708ef3bf30e07b58929e9',
      'e7310b36689ec722d2ea4643efc15bd8fa720c67',
    ),
  ],
  22: [
    '990080/library_hero.jpg',
    'frontend/src/images/hogwarts.webp',
    ...gallery(
      990080,
      '725bf58485beb4aa37a3a69c1e2baa69bf3e4653',
      'df93b5e8a183f7232d68be94ae78920a90de1443',
      'd4930d675af053dc1e61a876a34fc003e85e261f',
    ),
  ],
  23: [
    '1174180/library_hero.jpg',
    '1174180/library_hero.jpg',
    ...gallery(
      1174180,
      '66b553f4c209476d3e4ce25fa4714002cc914c4f',
      'bac60bacbf5da8945103648c08d27d5e202444ca',
      'd1a8f5a69155c3186c65d1da90491fcfd43663d9',
    ),
  ],
  24: [
    '668580/library_hero.jpg',
    '668580/library_hero.jpg',
    ...gallery(
      668580,
      '1dc8661cde295efc2d1ff8612e079f5c74803748',
      '2fce9ef441a18361b9ab8f1b1ac70160c8226577',
      '19b14ddac88c1f0d24c8061c1f38bebabfbbdff3',
    ),
  ],
  25: [
    '1817070/library_hero.jpg',
    '1817070/library_hero.jpg',
    ...gallery(
      1817070,
      'dfe778bf6d66e952e4acd4e1f926f7615b609ddf',
      '427677cf78195df94702f0a963cd9eaeb9d8935a',
      'dfba6f2477bfa42be69ddfdffbd421d3943d20bf',
    ),
  ],
};

async function source(name) {
  if (/^\d+\//.test(name)) {
    const response = await fetch(steam + name, {
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw new Error('Cannot download ' + name + ' (HTTP ' + response.status + ')');
    return Buffer.from(await response.arrayBuffer());
  }
  const file = name.startsWith('frontend/') ? name : 'backend/public/images/' + name;
  return execFileSync('git', ['show', original + ':' + file], {
    maxBuffer: 32 * 1024 * 1024,
  });
}

function cover(photo, id) {
  if (id === 19) photo.extract({ left: 0, top: 330, width: 2640, height: 1485 });
  if (id === 20) photo.extract({ left: 0, top: 0, width: 3488, height: 1962 });
  return photo.resize(640, 360, {
    position: [15, 16, 18, 21, 22, 23, 24, 25].includes(id) ? 'right' : 'center',
  });
}

await mkdir(media, { recursive: true });
sharp.concurrency(2);
sharp.cache(false);
let total = 0;
for (const game of catalog) {
  const paths = [game.cover, game.hero, ...game.screenshots];
  const assets = images[game.id];
  if (!assets || assets.length !== paths.length) throw new Error('Missing artwork for ' + game.title);
  const cache = new Map();
  for (const [i, path] of paths.entries()) {
    if (!/^\/media\/[a-z0-9-]+\.webp$/.test(path)) throw new Error('Invalid image path ' + path);
    if (!cache.has(assets[i])) cache.set(assets[i], await source(assets[i]));
    const photo = sharp(cache.get(assets[i]));
    if (i === 0) cover(photo, game.id);
    else if (i === 1) photo.resize({ width: 1600, withoutEnlargement: true });
    else photo.resize(960, 540);
    const { size } = await photo
      .webp({ quality: i === 1 ? 79 : 76, effort: 5 })
      .toFile(new URL(path.slice(7), media).pathname);
    total += size;
  }
  console.log('Converted ' + game.title);
}
console.log('Total size: ' + (total / 1e6).toFixed(2) + ' MB');
