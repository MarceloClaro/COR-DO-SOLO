# Servidor de coleta (Google Apps Script)

Recebe as análises que o APK envia todo dia às 12 h (só com o consentimento de quem usa o app). Ele:

- grava as análises numa planilha do Google, uma linha por análise, sem duplicar;
- guarda a miniatura da foto no Drive, só no nível de consentimento "resultados e foto";
- manda todo dia às 12 h um e-mail com o resumo e dois anexos, CSV e JSONL.

Custa zero e usa só uma conta Google. O e-mail vai para o dono do script, então nenhum endereço fica no código.

```
celular (12 h, com internet)  ──POST JSON──▶  Web App /exec  ──▶  planilha "analises"
                                                    │                 miniaturas no Drive
                                     gatilho 12 h ──┴──▶  e-mail: resumo + CSV + JSONL
```

## Instalar (3 passos, uns 3 minutos)

Use a conta Google que vai receber os dados. Não é preciso rodar nada no editor: o primeiro acesso à URL cria a planilha "GeoMaker Solo – análises recebidas", a pasta das miniaturas e o gatilho das 12 h.

1. Abra <https://script.new>. É um projeto novo do Apps Script.
2. Apague o conteúdo do editor e cole o código deste link (Ctrl+A, Ctrl+C):
   <https://raw.githubusercontent.com/MarceloClaro/COR-DO-SOLO/master/SOIL/servidor/coleta_apps_script.gs>.
   Salve com Ctrl+S.
3. Clique em **Implantar → Nova implantação**. Na engrenagem, escolha **App da Web** e preencha:
   - Executar como: **Eu**
   - Quem pode acessar: **Qualquer pessoa**

   Clique em **Implantar → Autorizar acesso** e escolha a sua conta.
   - Se aparecer "o Google não verificou este app", clique em **Avançado → Acessar** (o script é seu).
   - Copie a URL que termina em `/exec`.

Depois:

- Abra a URL no navegador. Deve aparecer `{"ok":true,...,"configurado":true}`, e a planilha surge no seu Drive.
- Cole a URL em [`../web/coleta.json`](../web/coleta.json), no campo `endpoint`, e gere o APK de novo:

  ```bash
  ANDROID_HOME=/caminho/do/android-sdk bash ferramentas/construir_apk.sh
  ```

Se a URL responder com um pedido de autorização, abra o editor, escolha a função **`configurar`**, clique em **Executar** e autorize. Isso só é preciso uma vez.

Opcional: em **Configurações do projeto → Propriedades do script**, você pode criar duas propriedades:
- `FUSO`: fuso do gatilho. O padrão é `America/Fortaleza`.
- `EMAIL_DESTINO`: endereço do resumo. O padrão é a conta que publicou.

Para atualizar o script sem trocar a URL, use **Implantar → Gerenciar implantações → editar (lápis) → Versão: nova versão**.

## Sem servidor

Se `endpoint` ficar vazio, às 12 h o celular mostra a notificação "N análises novas para a pesquisa". Ela abre o e-mail com um arquivo JSON anexado, endereçado ao `email_destino` de `coleta.json`. A pessoa só toca em enviar.

Esse arquivo serve direto para `ferramentas/preparar_metatreino.py`, como o JSONL do e-mail diário.

## Como o envio funciona no celular

- `Coleta.agendar` arma um alarme para as 12 h (AlarmManager, janela de 20 min, sem permissão de alarme exato).
- O alarme agenda um trabalho com o JobScheduler, que espera haver internet, tenta de novo com intervalo crescente e sobrevive a reinícios.
- O trabalho manda no máximo 100 análises por vez e marca cada uma como enviada quando o servidor responde.
- As análises ficam em SQLite (`coleta.db`) até serem enviadas. Sem consentimento, nada sai do aparelho.
- O app no navegador não envia nada sozinho: lá o banco sai pelo botão **Exportar banco (JSONL)** em "Sobre".

## Limites da conta gratuita do Google

| Recurso | Limite | Efeito |
|---|---|---|
| Destinatários de e-mail por dia | 100 | Sobra: é 1 e-mail por dia |
| Tempo de gatilhos por dia | 90 min | O resumo diário leva segundos |
| Tempo por execução | 6 min | Cada envio leva no máximo 500 análises |
| Células por planilha | 10 milhões | Cerca de 380 mil análises com 26 colunas |
| Drive | 15 GB, compartilhados com o Gmail | Cada miniatura de 160 px tem poucos kB |

Fonte: [Quotas for Google Services](https://developers.google.com/apps-script/guides/services/quotas). Os limites mudam; confira lá.

## Segurança e privacidade

- A URL `/exec` fica dentro do APK, então qualquer pessoa pode descobri-la. Por isso o script:
  - confere o esquema e o tamanho de cada envio;
  - recusa lotes com mais de 500 análises e fotos com mais de 300 kB;
  - ignora análises com id repetido.
- Uma chave secreta no APK não resolveria: ela também seria extraída do APK.
- Os dados chegam com um código pseudônimo do aparelho (`ap-…`), nunca com nome, e-mail ou telefone.
  - A pessoa vê esse código em "Sobre" e pode pedir para consultar ou apagar os seus dados (LGPD, art. 18). Para isso, filtre a planilha pela coluna `aparelho`.
- As coordenadas de GPS podem identificar uma propriedade rural.
  - Não publique a planilha.
  - Para divulgar os dados, arredonde as coordenadas ou agregue por município.
- A planilha e a pasta do Drive são privadas da conta que publicou o script. Compartilhe só com a equipe da pesquisa.

## Arquivos

| Arquivo | O que é |
|---|---|
| `coleta_apps_script.gs` | O servidor: `doGet` e `doPost` (que se configuram no primeiro acesso), `configurar` e `resumoDiario` |
| `../tests/js/apps_script.test.js` | Teste com os serviços do Google simulados: gatilho das 12 h, duplicatas, consentimento e e-mail |
