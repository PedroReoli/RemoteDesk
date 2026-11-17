# Diagnóstico para participar do piloto

Envie somente `Diagnostico-RemoteDesk.bat` para a pessoa no segundo Windows.
Ela deve executar por duplo clique na rede que usará no teste e devolver o arquivo
`RemoteDesk-diagnostico-*.txt`, gerado na mesma pasta (ou na Área de Trabalho quando
a pasta não permite gravação). O BAT funciona sozinho, sem instalar o RemoteDesk.

O relatório contém data, versão/arquitetura do Windows, IPv4 público e resultados
da API HTTPS e do handshake TLS do relay. A consulta de IP usa `api4.ipify.org`.
Não coleta nome do computador, usuário, IP local, tokens ou tela, e não envia o
relatório automaticamente. Compartilhe o TXT por canal privado.

Antes da liberação do IP, falhar no relay é esperado. IP dinâmico ou troca de rede
exigem repetir o diagnóstico e atualizar a allowlist na VPS. O diagnóstico não
autentica uma sessão nem testa VIEW/CONTROL.
