# Lumen by easy

A minimalist wallpaper picker for Windows. It opens when you turn on your PC, you pick a wallpaper, and it closes so nothing runs in the background.

![Lumen](docs/hero.webp)

## Download

Get the latest version from [Releases](../../releases/latest). Unzip it into a folder you will keep and open `Lumen.exe`.

Windows may show "Windows protected your PC" because the app is not code-signed yet. Click More info, then Run anyway.

## Features

- Opens at login and closes by itself after you choose, or after a few minutes
- Full-screen preview before applying, with arrows to browse (can be turned off in Settings)
- Smooth with 4K, 8K and very large image files
- Random pick from everything, your favorites or one folder
- Custom folders: name them and choose which wallpapers go in each
- Favorites with a double-click
- Several source folders, subfolders included
- English, Spanish, German, French and Portuguese

## Build from source

```
npm install
npm run dist
```

The Windows build ends up in `dist/`.

Made by [byeasy.tech](https://byeasy.tech).
