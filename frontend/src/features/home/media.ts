const media = import.meta.glob<string>([
  '../../../prototypes/homepage/home/evaluation/*.{png,mp4}',
  '../../../prototypes/homepage/home/door-paint/field.png',
], { eager: true, query: '?url', import: 'default' })

export function homeMedia(path: string) {
  const url = media['../../../prototypes/homepage/' + path]
  if (!url) throw new Error('Missing home media: ' + path)
  return url
}
