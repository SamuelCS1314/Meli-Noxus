insert into public.usuarios (auth_id, nome, login, id_perfil, ativo, adm) values
 ('00000000-0000-0000-0000-000000000001','Admin Teste','admin@teste.com',(select id_perfil from perfis where codigo='admin'),true,true),
 ('00000000-0000-0000-0000-000000000002','Motorista Teste','motorista@teste.com',(select id_perfil from perfis where codigo='motorista'),true,false),
 ('00000000-0000-0000-0000-000000000003','Divulgação Teste','divulgacao@teste.com',(select id_perfil from perfis where codigo='divulgacao'),true,false),
 ('00000000-0000-0000-0000-000000000004','Motorista Inativo','motorista.inativo@teste.com',(select id_perfil from perfis where codigo='motorista'),false,false);
select app.definir_segredo('api', 'segredo-api-local-de-teste-com-mais-de-32-caracteres');
