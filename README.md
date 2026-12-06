<p align="center"><img src="docs/logo.png" alt="ReqLab" width="180"></p>

# ReqLab

Cliente de API para desktop Windows, feito com Tauri 2, React, TypeScript e Tailwind v4.
Usa tema dark com destaques verdes em contornos e bordas.

![ReqLab](docs/screenshot.png)

## Stack

- **Tauri 2** (Rust + WebView2): janela sem moldura, com barra de título própria
- **React 19 + TypeScript + Vite**
- **Tailwind CSS v4**: os tokens de tema ficam em `src/index.css` (`@theme`)
- **Zustand**: estado e persistência local (`src/store.ts`)
- **CodeMirror 6**: editor e visualizador de JSON (`src/components/CodeView.tsx`)
- **Lucide** para os ícones. As fontes **Geist** (interface) e **Geist Mono** (usada em todo texto monospace) vêm embutidas, então funcionam offline
- As requisições HTTP saem pelo Rust via **reqwest** (`src-tauri/src/lib.rs`), sem CORS
- **i18n** próprio (`src/i18n.ts`): inglês (padrão), português e espanhol

## Publicar uma release

O workflow `.github/workflows/release.yml` compila os instaladores no GitHub Actions e cria uma
release em **rascunho** com todos anexados:

| Sistema | Arquivos |
| --- | --- |
| Windows | `.msi` e `-setup.exe` |
| Linux (x64) | `.deb` (Debian/Ubuntu/Mint), `.rpm` (Fedora/RHEL/openSUSE) e `.AppImage` (qualquer distro) |

Os pacotes Linux são gerados no Ubuntu 22.04, para rodarem também em distribuições um pouco mais antigas.

1. Atualize a versão em `src-tauri/tauri.conf.json`, `package.json` e `src-tauri/Cargo.toml`.
2. Faça commit na `main` e envie uma tag com a mesma versão:

```bash
git tag v0.2.0
```

```bash
git push origin v0.2.0
```

3. Quando o workflow terminar, revise o rascunho em **Releases** e clique em **Publish release**.

O workflow falha logo no início se a tag não bater com a versão do `tauri.conf.json`.

## Configurações

Abra pelo ícone de engrenagem no rodapé da sidebar ou com **Ctrl+,**:

- **Modo compacto**: define `data-density="compact"` no `<html>`, e as classes `compact:` reduzem espaçamentos e tamanhos
- **Cantos arredondados**: quando desativado, define `data-corners="square"` e zera as variáveis `--radius-*`
- **Cor de destaque**: 9 cores prontas ou uma cor personalizada. Ela sobrescreve `--color-accent` em runtime
- **Idioma**: English, Português ou Español
- **Restaurar dados de exemplo**: recarrega os exemplos da Fake Store API

![Configurações](docs/settings.png)

## Exemplos

As coleções iniciais usam a [Fake Store API](https://fakestoreapi.com/docs) (`{{base_url}}` = `https://fakestoreapi.com`):
listar, buscar, criar, atualizar e excluir produtos, listar categorias, carrinhos, usuários e login (que retorna um JWT).
As operações de escrita são simuladas pela API.

## Rodar no Windows

Pré-requisitos: [Node.js](https://nodejs.org) 20+, [Rust](https://rustup.rs) (toolchain MSVC) e a carga
"Desktop development with C++" do Visual Studio Build Tools. O WebView2 já vem no Windows 10/11.

> Se o projeto estiver no WSL, copie-o para uma pasta do Windows (sem `node_modules`, `dist` e
> `src-tauri/target`) e rode os comandos no PowerShell.

```powershell
npm install
npm run tauri dev      # desenvolvimento
npm run tauri build    # gera .msi e .exe em src-tauri/target/release/bundle
```

No Linux (Ubuntu/Debian), instale antes as dependências de build e gere os pacotes:

```bash
sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev libdbus-1-dev patchelf file
```

```bash
npm run tauri build -- --bundles deb,rpm,appimage
```

`npm run dev` abre só a interface no navegador (http://localhost:1420). Nesse modo as requisições
usam `fetch` e ficam sujeitas a CORS.

## Segurança

- **CSP restrita** (`src-tauri/tauri.conf.json`): só scripts, fontes e imagens do próprio app; nenhuma conexão de rede pelo WebView além do IPC do Tauri
- **`freezePrototype`** ativado, contra poluição de protótipo
- **Permissões mínimas**: só as de janela (minimizar, maximizar, fechar, arrastar); nenhum plugin extra
- **`send_request`**: aceita só `http`/`https`, com timeout de 30 s (10 s para conectar) e limite de 50 MB por resposta
- Tokens e senhas ainda ficam em texto no armazenamento local do WebView; mover para o Gerenciador de Credenciais do Windows é o próximo passo

## Atalhos

Clique com o botão direito numa aba, numa requisição ou numa coleção para renomear, duplicar, excluir ou fechar abas. Duplo clique também renomeia.

| Ação | Tecla |
|---|---|
| Enviar | Ctrl+Enter |
| Salvar | Ctrl+S |
| Salvar tudo | Ctrl+Shift+S |
| Buscar | Ctrl+K |
| Nova requisição | Ctrl+N |
| Fechar aba | Ctrl+W |
| Fechar todas as abas | Ctrl+Shift+W |
| Renomear requisição ativa | F2 |
| Próxima aba | Ctrl+Tab |
| Configurações | Ctrl+, |

## Estrutura

```
src/
  App.tsx                 layout e atalhos
  store.ts                coleções, abas, rascunhos, ambientes, histórico
  lib/http.ts             interpolação de {{vars}}, montagem da URL, cURL, envio
  lib/seed.ts             dados iniciais (Fake Store API)
  i18n.ts                 traduções en/pt/es + hook useT()
  components/             Sidebar, TopBar, RequestHeader, RequestPanel, ResponsePanel, SettingsPage…
src-tauri/
  src/lib.rs              comando `send_request` (reqwest)
  tauri.conf.json         janela 1440×900 sem decorações
```
