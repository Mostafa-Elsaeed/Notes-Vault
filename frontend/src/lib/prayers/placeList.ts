// Countries and their cities: name, latitude, longitude and time zone. The first ones are those of the tz database (zone.tab), which is in the
// public domain. Large countries have more, because a few hundred kilometres are many minutes.

export const PLACE_LIST = `
AD|Andorra;42.5;1.52;Europe/Andorra
AE|Dubai;25.3;55.3;Asia/Dubai|Abu Dhabi;24.45;54.38;Asia/Dubai|Fujairah;25.13;56.33;Asia/Dubai
AF|Kabul;34.52;69.2;Asia/Kabul|Herat;34.35;62.2;Asia/Kabul|Kandahar;31.61;65.71;Asia/Kabul|Mazar-i-Sharif;36.71;67.11;Asia/Kabul
AG|Antigua;17.05;-61.8;America/Antigua
AI|Anguilla;18.2;-63.07;America/Anguilla
AL|Tirane;41.33;19.83;Europe/Tirane
AM|Yerevan;40.18;44.5;Asia/Yerevan
AO|Luanda;-8.8;13.23;Africa/Luanda
AR|Buenos Aires, Argentina;-34.6;-58.45;America/Argentina/Buenos_Aires|Cordoba, Argentina;-31.4;-64.18;America/Argentina/Cordoba|Salta, Argentina;-24.78;-65.42;America/Argentina/Salta|Jujuy, Argentina;-24.18;-65.3;America/Argentina/Jujuy|Tucuman, Argentina;-26.82;-65.22;America/Argentina/Tucuman|Catamarca, Argentina;-28.47;-65.78;America/Argentina/Catamarca|La Rioja, Argentina;-29.43;-66.85;America/Argentina/La_Rioja|San Juan, Argentina;-31.53;-68.52;America/Argentina/San_Juan|Mendoza, Argentina;-32.88;-68.82;America/Argentina/Mendoza|San Luis, Argentina;-33.32;-66.35;America/Argentina/San_Luis|Rio Gallegos, Argentina;-51.63;-69.22;America/Argentina/Rio_Gallegos|Ushuaia, Argentina;-54.8;-68.3;America/Argentina/Ushuaia
AS|Pago Pago;-14.27;-170.7;Pacific/Pago_Pago
AT|Vienna;48.22;16.33;Europe/Vienna
AU|Lord Howe;-31.55;159.08;Australia/Lord_Howe|Macquarie;-54.5;158.95;Antarctica/Macquarie|Hobart;-42.88;147.32;Australia/Hobart|Melbourne;-37.82;144.97;Australia/Melbourne|Sydney;-33.87;151.22;Australia/Sydney|Broken Hill;-31.95;141.45;Australia/Broken_Hill|Brisbane;-27.47;153.03;Australia/Brisbane|Lindeman;-20.27;149;Australia/Lindeman|Adelaide;-34.92;138.58;Australia/Adelaide|Darwin;-12.47;130.83;Australia/Darwin|Perth;-31.95;115.85;Australia/Perth|Eucla;-31.72;128.87;Australia/Eucla
AW|Aruba;12.5;-69.97;America/Aruba
AX|Mariehamn;60.1;19.95;Europe/Mariehamn
AZ|Baku;40.38;49.85;Asia/Baku
BA|Sarajevo;43.87;18.42;Europe/Sarajevo
BB|Barbados;13.1;-59.62;America/Barbados
BD|Dhaka;23.72;90.42;Asia/Dhaka|Chattogram;22.36;91.78;Asia/Dhaka|Sylhet;24.89;91.87;Asia/Dhaka|Rajshahi;24.37;88.6;Asia/Dhaka
BE|Brussels;50.83;4.33;Europe/Brussels|Antwerp;51.22;4.4;Europe/Brussels
BF|Ouagadougou;12.37;-1.52;Africa/Ouagadougou
BG|Sofia;42.68;23.32;Europe/Sofia
BH|Bahrain;26.38;50.58;Asia/Bahrain
BI|Bujumbura;-3.38;29.37;Africa/Bujumbura
BJ|Porto-Novo;6.48;2.62;Africa/Porto-Novo
BL|St Barthelemy;17.88;-62.85;America/St_Barthelemy
BM|Bermuda;32.28;-64.77;Atlantic/Bermuda
BN|Brunei;4.93;114.92;Asia/Brunei
BO|La Paz;-16.5;-68.15;America/La_Paz
BQ|Kralendijk;12.15;-68.28;America/Kralendijk
BR|Noronha;-3.85;-32.42;America/Noronha|Belem;-1.45;-48.48;America/Belem|Fortaleza;-3.72;-38.5;America/Fortaleza|Recife;-8.05;-34.9;America/Recife|Araguaina;-7.2;-48.2;America/Araguaina|Maceio;-9.67;-35.72;America/Maceio|Bahia;-12.98;-38.52;America/Bahia|Sao Paulo;-23.53;-46.62;America/Sao_Paulo|Campo Grande;-20.45;-54.62;America/Campo_Grande|Cuiaba;-15.58;-56.08;America/Cuiaba|Santarem;-2.43;-54.87;America/Santarem|Porto Velho;-8.77;-63.9;America/Porto_Velho|Boa Vista;2.82;-60.67;America/Boa_Vista|Manaus;-3.13;-60.02;America/Manaus|Eirunepe;-6.67;-69.87;America/Eirunepe|Rio Branco;-9.97;-67.8;America/Rio_Branco
BS|Nassau;25.08;-77.35;America/Nassau
BT|Thimphu;27.47;89.65;Asia/Thimphu
BW|Gaborone;-24.65;25.92;Africa/Gaborone
BY|Minsk;53.9;27.57;Europe/Minsk
BZ|Belize;17.5;-88.2;America/Belize
CA|St Johns;47.57;-52.72;America/St_Johns|Halifax;44.65;-63.6;America/Halifax|Glace Bay;46.2;-59.95;America/Glace_Bay|Moncton;46.1;-64.78;America/Moncton|Goose Bay;53.33;-60.42;America/Goose_Bay|Blanc-Sablon;51.42;-57.12;America/Blanc-Sablon|Toronto;43.65;-79.38;America/Toronto|Iqaluit;63.73;-68.47;America/Iqaluit|Atikokan;48.76;-91.62;America/Atikokan|Winnipeg;49.88;-97.15;America/Winnipeg|Resolute;74.7;-94.83;America/Resolute|Rankin Inlet;62.82;-92.08;America/Rankin_Inlet|Regina;50.4;-104.65;America/Regina|Swift Current;50.28;-107.83;America/Swift_Current|Edmonton;53.55;-113.47;America/Edmonton|Cambridge Bay;69.11;-105.05;America/Cambridge_Bay|Inuvik;68.35;-133.72;America/Inuvik|Vancouver;49.27;-123.12;America/Vancouver|Creston;49.1;-116.52;America/Creston|Dawson Creek;55.77;-120.23;America/Dawson_Creek|Fort Nelson;58.8;-122.7;America/Fort_Nelson|Whitehorse;60.72;-135.05;America/Whitehorse|Dawson;64.07;-139.42;America/Dawson|Montreal;45.5;-73.57;America/Toronto|Ottawa;45.42;-75.7;America/Toronto|Calgary;51.05;-114.07;America/Edmonton
CC|Cocos;-12.17;96.92;Indian/Cocos
CD|Kinshasa;-4.3;15.3;Africa/Kinshasa|Lubumbashi;-11.67;27.47;Africa/Lubumbashi
CF|Bangui;4.37;18.58;Africa/Bangui
CG|Brazzaville;-4.27;15.28;Africa/Brazzaville
CH|Zurich;47.38;8.53;Europe/Zurich
CI|Abidjan;5.32;-4.03;Africa/Abidjan
CK|Rarotonga;-21.23;-159.77;Pacific/Rarotonga
CL|Santiago;-33.45;-70.67;America/Santiago|Coyhaique;-45.57;-72.07;America/Coyhaique|Punta Arenas;-53.15;-70.92;America/Punta_Arenas|Easter;-27.15;-109.43;Pacific/Easter
CM|Douala;4.05;9.7;Africa/Douala
CN|Shanghai;31.23;121.47;Asia/Shanghai|Urumqi;43.8;87.58;Asia/Urumqi|Beijing;39.9;116.41;Asia/Shanghai
CO|Bogota;4.6;-74.08;America/Bogota
CR|Costa Rica;9.93;-84.08;America/Costa_Rica
CU|Havana;23.13;-82.37;America/Havana
CV|Cape Verde;14.92;-23.52;Atlantic/Cape_Verde
CW|Curacao;12.18;-69;America/Curacao
CX|Christmas;-10.42;105.72;Indian/Christmas
CY|Nicosia;35.17;33.37;Asia/Nicosia|Famagusta;35.12;33.95;Asia/Famagusta
CZ|Prague;50.08;14.43;Europe/Prague
DE|Berlin;52.5;13.37;Europe/Berlin|Busingen;47.7;8.68;Europe/Busingen|Hamburg;53.55;9.99;Europe/Berlin|Munich;48.14;11.58;Europe/Berlin|Cologne;50.94;6.96;Europe/Berlin|Frankfurt;50.11;8.68;Europe/Berlin|Stuttgart;48.78;9.18;Europe/Berlin
DJ|Djibouti;11.6;43.15;Africa/Djibouti
DK|Copenhagen;55.67;12.58;Europe/Copenhagen
DM|Dominica;15.3;-61.4;America/Dominica
DO|Santo Domingo;18.47;-69.9;America/Santo_Domingo
DZ|Algiers;36.78;3.05;Africa/Algiers|Oran;35.7;-0.63;Africa/Algiers|Constantine;36.37;6.61;Africa/Algiers
EC|Guayaquil;-2.17;-79.83;America/Guayaquil|Galapagos;-0.9;-89.6;Pacific/Galapagos
EE|Tallinn;59.42;24.75;Europe/Tallinn
EG|Cairo;30.05;31.25;Africa/Cairo|Alexandria;31.2;29.92;Africa/Cairo|Aswan;24.09;32.9;Africa/Cairo|Luxor;25.69;32.64;Africa/Cairo|Mansoura;31.04;31.38;Africa/Cairo|Asyut;27.18;31.18;Africa/Cairo|Port Said;31.26;32.3;Africa/Cairo|Hurghada;27.26;33.81;Africa/Cairo
EH|El Aaiun;27.15;-13.2;Africa/El_Aaiun
ER|Asmara;15.33;38.88;Africa/Asmara
ES|Madrid;40.4;-3.68;Europe/Madrid|Ceuta;35.88;-5.32;Africa/Ceuta|Canary;28.1;-15.4;Atlantic/Canary|Barcelona;41.39;2.17;Europe/Madrid|Seville;37.39;-5.99;Europe/Madrid
ET|Addis Ababa;9.03;38.7;Africa/Addis_Ababa
FI|Helsinki;60.17;24.97;Europe/Helsinki
FJ|Fiji;-18.13;178.42;Pacific/Fiji
FK|Stanley;-51.7;-57.85;Atlantic/Stanley
FM|Chuuk;7.42;151.78;Pacific/Chuuk|Pohnpei;6.97;158.22;Pacific/Pohnpei|Kosrae;5.32;162.98;Pacific/Kosrae
FO|Faroe;62.02;-6.77;Atlantic/Faroe
FR|Paris;48.87;2.33;Europe/Paris|Marseille;43.3;5.37;Europe/Paris|Lyon;45.76;4.84;Europe/Paris|Lille;50.63;3.06;Europe/Paris|Toulouse;43.6;1.44;Europe/Paris|Strasbourg;48.57;7.75;Europe/Paris
GA|Libreville;0.38;9.45;Africa/Libreville
GB|London;51.51;-0.13;Europe/London|Birmingham;52.48;-1.9;Europe/London|Manchester;53.48;-2.24;Europe/London|Bradford;53.79;-1.75;Europe/London|Glasgow;55.86;-4.25;Europe/London|Cardiff;51.48;-3.18;Europe/London
GD|Grenada;12.05;-61.75;America/Grenada
GE|Tbilisi;41.72;44.82;Asia/Tbilisi
GF|Cayenne;4.93;-52.33;America/Cayenne
GG|Guernsey;49.45;-2.54;Europe/Guernsey
GH|Accra;5.55;-0.22;Africa/Accra
GI|Gibraltar;36.13;-5.35;Europe/Gibraltar
GL|Nuuk;64.18;-51.73;America/Nuuk|Danmarkshavn;76.77;-18.67;America/Danmarkshavn|Scoresbysund;70.48;-21.97;America/Scoresbysund|Thule;76.57;-68.78;America/Thule
GM|Banjul;13.47;-16.65;Africa/Banjul
GN|Conakry;9.52;-13.72;Africa/Conakry
GP|Guadeloupe;16.23;-61.53;America/Guadeloupe
GQ|Malabo;3.75;8.78;Africa/Malabo
GR|Athens;37.97;23.72;Europe/Athens
GT|Guatemala;14.63;-90.52;America/Guatemala
GU|Guam;13.47;144.75;Pacific/Guam
GW|Bissau;11.85;-15.58;Africa/Bissau
GY|Guyana;6.8;-58.17;America/Guyana
HK|Hong Kong;22.28;114.15;Asia/Hong_Kong
HN|Tegucigalpa;14.1;-87.22;America/Tegucigalpa
HR|Zagreb;45.8;15.97;Europe/Zagreb
HT|Port-au-Prince;18.53;-72.33;America/Port-au-Prince
HU|Budapest;47.5;19.08;Europe/Budapest
ID|Jakarta;-6.17;106.8;Asia/Jakarta|Pontianak;-0.03;109.33;Asia/Pontianak|Makassar;-5.12;119.4;Asia/Makassar|Jayapura;-2.53;140.7;Asia/Jayapura|Surabaya;-7.26;112.75;Asia/Jakarta|Bandung;-6.92;107.61;Asia/Jakarta|Medan;3.6;98.67;Asia/Jakarta|Yogyakarta;-7.8;110.37;Asia/Jakarta
IE|Dublin;53.33;-6.25;Europe/Dublin
IL|Jerusalem;31.78;35.22;Asia/Jerusalem
IM|Isle of Man;54.15;-4.47;Europe/Isle_of_Man
IN|Kolkata;22.53;88.37;Asia/Kolkata|Delhi;28.61;77.21;Asia/Kolkata|Mumbai;19.08;72.88;Asia/Kolkata|Hyderabad;17.39;78.49;Asia/Kolkata|Bengaluru;12.97;77.59;Asia/Kolkata|Lucknow;26.85;80.95;Asia/Kolkata|Srinagar;34.08;74.8;Asia/Kolkata|Kochi;9.93;76.27;Asia/Kolkata
IO|Chagos;-7.33;72.42;Indian/Chagos
IQ|Baghdad;33.35;44.42;Asia/Baghdad|Basra;30.51;47.81;Asia/Baghdad|Mosul;36.34;43.13;Asia/Baghdad|Erbil;36.19;44.01;Asia/Baghdad|Najaf;32;44.33;Asia/Baghdad
IR|Tehran;35.67;51.43;Asia/Tehran|Mashhad;36.3;59.61;Asia/Tehran|Isfahan;32.65;51.67;Asia/Tehran|Shiraz;29.59;52.58;Asia/Tehran|Tabriz;38.08;46.29;Asia/Tehran|Qom;34.64;50.88;Asia/Tehran
IS|Reykjavik;64.15;-21.85;Atlantic/Reykjavik
IT|Rome;41.9;12.48;Europe/Rome|Milan;45.46;9.19;Europe/Rome
JE|Jersey;49.18;-2.11;Europe/Jersey
JM|Jamaica;17.97;-76.79;America/Jamaica
JO|Amman;31.95;35.93;Asia/Amman
JP|Tokyo;35.65;139.74;Asia/Tokyo
KE|Nairobi;-1.28;36.82;Africa/Nairobi
KG|Bishkek;42.9;74.6;Asia/Bishkek
KH|Phnom Penh;11.55;104.92;Asia/Phnom_Penh
KI|Tarawa;1.42;173;Pacific/Tarawa|Kanton;-2.78;-171.72;Pacific/Kanton|Kiritimati;1.87;-157.33;Pacific/Kiritimati
KM|Comoro;-11.68;43.27;Indian/Comoro
KN|St Kitts;17.3;-62.72;America/St_Kitts
KP|Pyongyang;39.02;125.75;Asia/Pyongyang
KR|Seoul;37.55;126.97;Asia/Seoul
KW|Kuwait;29.33;47.98;Asia/Kuwait
KY|Cayman;19.3;-81.38;America/Cayman
KZ|Almaty;43.25;76.95;Asia/Almaty|Qyzylorda;44.8;65.47;Asia/Qyzylorda|Qostanay;53.2;63.62;Asia/Qostanay|Aqtobe;50.28;57.17;Asia/Aqtobe|Aqtau;44.52;50.27;Asia/Aqtau|Atyrau;47.12;51.93;Asia/Atyrau|Oral;51.22;51.35;Asia/Oral
LA|Vientiane;17.97;102.6;Asia/Vientiane
LB|Beirut;33.88;35.5;Asia/Beirut
LC|St Lucia;14.02;-61;America/St_Lucia
LI|Vaduz;47.15;9.52;Europe/Vaduz
LK|Colombo;6.93;79.85;Asia/Colombo
LR|Monrovia;6.3;-10.78;Africa/Monrovia
LS|Maseru;-29.47;27.5;Africa/Maseru
LT|Vilnius;54.68;25.32;Europe/Vilnius
LU|Luxembourg;49.6;6.15;Europe/Luxembourg
LV|Riga;56.95;24.1;Europe/Riga
LY|Tripoli;32.9;13.18;Africa/Tripoli|Benghazi;32.12;20.07;Africa/Tripoli
MA|Casablanca;33.65;-7.58;Africa/Casablanca|Rabat;34.02;-6.84;Africa/Casablanca|Marrakesh;31.63;-8;Africa/Casablanca|Fes;34.03;-5;Africa/Casablanca|Tangier;35.77;-5.8;Africa/Casablanca|Agadir;30.43;-9.6;Africa/Casablanca
MC|Monaco;43.7;7.38;Europe/Monaco
MD|Chisinau;47;28.83;Europe/Chisinau
ME|Podgorica;42.43;19.27;Europe/Podgorica
MF|Marigot;18.07;-63.08;America/Marigot
MG|Antananarivo;-18.92;47.52;Indian/Antananarivo
MH|Majuro;7.15;171.2;Pacific/Majuro|Kwajalein;9.08;167.33;Pacific/Kwajalein
MK|Skopje;41.98;21.43;Europe/Skopje
ML|Bamako;12.65;-8;Africa/Bamako
MM|Yangon;16.78;96.17;Asia/Yangon
MN|Ulaanbaatar;47.92;106.88;Asia/Ulaanbaatar|Hovd;48.02;91.65;Asia/Hovd
MO|Macau;22.2;113.54;Asia/Macau
MP|Saipan;15.2;145.75;Pacific/Saipan
MQ|Martinique;14.6;-61.08;America/Martinique
MR|Nouakchott;18.1;-15.95;Africa/Nouakchott
MS|Montserrat;16.72;-62.22;America/Montserrat
MT|Malta;35.9;14.52;Europe/Malta
MU|Mauritius;-20.17;57.5;Indian/Mauritius
MV|Maldives;4.17;73.5;Indian/Maldives
MW|Blantyre;-15.78;35;Africa/Blantyre
MX|Mexico City;19.4;-99.15;America/Mexico_City|Cancun;21.08;-86.77;America/Cancun|Merida;20.97;-89.62;America/Merida|Monterrey;25.67;-100.32;America/Monterrey|Matamoros;25.83;-97.5;America/Matamoros|Chihuahua;28.63;-106.08;America/Chihuahua|Ciudad Juarez;31.73;-106.48;America/Ciudad_Juarez|Ojinaga;29.57;-104.42;America/Ojinaga|Mazatlan;23.22;-106.42;America/Mazatlan|Bahia Banderas;20.8;-105.25;America/Bahia_Banderas|Hermosillo;29.07;-110.97;America/Hermosillo|Tijuana;32.53;-117.02;America/Tijuana
MY|Kuala Lumpur;3.17;101.7;Asia/Kuala_Lumpur|Kuching;1.55;110.33;Asia/Kuching|Johor Bahru;1.49;103.74;Asia/Kuala_Lumpur|Penang;5.42;100.33;Asia/Kuala_Lumpur|Kota Bharu;6.13;102.24;Asia/Kuala_Lumpur
MZ|Maputo;-25.97;32.58;Africa/Maputo
NA|Windhoek;-22.57;17.1;Africa/Windhoek
NC|Noumea;-22.27;166.45;Pacific/Noumea
NE|Niamey;13.52;2.12;Africa/Niamey
NF|Norfolk;-29.05;167.97;Pacific/Norfolk
NG|Lagos;6.45;3.4;Africa/Lagos|Kano;12;8.52;Africa/Lagos|Abuja;9.06;7.49;Africa/Lagos|Maiduguri;11.83;13.15;Africa/Lagos
NI|Managua;12.15;-86.28;America/Managua
NL|Amsterdam;52.37;4.9;Europe/Amsterdam|Rotterdam;51.92;4.48;Europe/Amsterdam
NO|Oslo;59.92;10.75;Europe/Oslo
NP|Kathmandu;27.72;85.32;Asia/Kathmandu
NR|Nauru;-0.52;166.92;Pacific/Nauru
NU|Niue;-19.02;-169.92;Pacific/Niue
NZ|Auckland;-36.87;174.77;Pacific/Auckland|Chatham;-43.95;-176.55;Pacific/Chatham
OM|Muscat;23.6;58.58;Asia/Muscat|Salalah;17.02;54.09;Asia/Muscat
PA|Panama;8.97;-79.53;America/Panama
PE|Lima;-12.05;-77.05;America/Lima
PF|Tahiti;-17.53;-149.57;Pacific/Tahiti|Marquesas;-9;-139.5;Pacific/Marquesas|Gambier;-23.13;-134.95;Pacific/Gambier
PG|Port Moresby;-9.5;147.17;Pacific/Port_Moresby|Bougainville;-6.22;155.57;Pacific/Bougainville
PH|Manila;14.59;120.97;Asia/Manila
PK|Karachi;24.87;67.05;Asia/Karachi|Islamabad;33.68;73.05;Asia/Karachi|Lahore;31.55;74.34;Asia/Karachi|Peshawar;34.01;71.58;Asia/Karachi|Quetta;30.18;67;Asia/Karachi|Multan;30.16;71.52;Asia/Karachi
PL|Warsaw;52.25;21;Europe/Warsaw
PM|Miquelon;47.05;-56.33;America/Miquelon
PN|Pitcairn;-25.07;-130.08;Pacific/Pitcairn
PR|Puerto Rico;18.47;-66.11;America/Puerto_Rico
PS|Gaza;31.5;34.47;Asia/Gaza|Hebron;31.53;35.09;Asia/Hebron|Jerusalem;31.78;35.23;Asia/Hebron|Nablus;32.22;35.26;Asia/Hebron
PT|Lisbon;38.72;-9.13;Europe/Lisbon|Madeira;32.63;-16.9;Atlantic/Madeira|Azores;37.73;-25.67;Atlantic/Azores
PW|Palau;7.33;134.48;Pacific/Palau
PY|Asuncion;-25.27;-57.67;America/Asuncion
QA|Qatar;25.28;51.53;Asia/Qatar
RE|Reunion;-20.87;55.47;Indian/Reunion
RO|Bucharest;44.43;26.1;Europe/Bucharest
RS|Belgrade;44.83;20.5;Europe/Belgrade
RU|Kaliningrad;54.72;20.5;Europe/Kaliningrad|Moscow;55.76;37.62;Europe/Moscow|Kirov;58.6;49.65;Europe/Kirov|Volgograd;48.73;44.42;Europe/Volgograd|Astrakhan;46.35;48.05;Europe/Astrakhan|Saratov;51.57;46.03;Europe/Saratov|Ulyanovsk;54.33;48.4;Europe/Ulyanovsk|Samara;53.2;50.15;Europe/Samara|Yekaterinburg;56.85;60.6;Asia/Yekaterinburg|Omsk;55;73.4;Asia/Omsk|Novosibirsk;55.03;82.92;Asia/Novosibirsk|Barnaul;53.37;83.75;Asia/Barnaul|Tomsk;56.5;84.97;Asia/Tomsk|Novokuznetsk;53.75;87.12;Asia/Novokuznetsk|Krasnoyarsk;56.02;92.83;Asia/Krasnoyarsk|Irkutsk;52.27;104.33;Asia/Irkutsk|Chita;52.05;113.47;Asia/Chita|Yakutsk;62;129.67;Asia/Yakutsk|Khandyga;62.66;135.55;Asia/Khandyga|Vladivostok;43.17;131.93;Asia/Vladivostok|Ust-Nera;64.56;143.23;Asia/Ust-Nera|Magadan;59.57;150.8;Asia/Magadan|Sakhalin;46.97;142.7;Asia/Sakhalin|Srednekolymsk;67.47;153.72;Asia/Srednekolymsk|Kamchatka;53.02;158.65;Asia/Kamchatka|Anadyr;64.75;177.48;Asia/Anadyr|Kazan;55.8;49.11;Europe/Moscow|Makhachkala;42.98;47.5;Europe/Moscow
RW|Kigali;-1.95;30.07;Africa/Kigali
SA|Riyadh;24.63;46.72;Asia/Riyadh|Mecca;21.42;39.83;Asia/Riyadh|Medina;24.47;39.61;Asia/Riyadh|Jeddah;21.49;39.19;Asia/Riyadh|Dammam;26.43;50.1;Asia/Riyadh|Abha;18.22;42.51;Asia/Riyadh|Tabuk;28.38;36.57;Asia/Riyadh
SB|Guadalcanal;-9.53;160.2;Pacific/Guadalcanal
SC|Mahe;-4.67;55.47;Indian/Mahe
SD|Khartoum;15.6;32.53;Africa/Khartoum|Port Sudan;19.62;37.22;Africa/Khartoum
SE|Stockholm;59.33;18.05;Europe/Stockholm|Malmö;55.6;13;Europe/Stockholm|Gothenburg;57.71;11.97;Europe/Stockholm
SG|Singapore;1.28;103.85;Asia/Singapore
SH|St Helena;-15.92;-5.7;Atlantic/St_Helena
SI|Ljubljana;46.05;14.52;Europe/Ljubljana
SJ|Longyearbyen;78;16;Arctic/Longyearbyen
SK|Bratislava;48.15;17.12;Europe/Bratislava
SL|Freetown;8.5;-13.25;Africa/Freetown
SM|San Marino;43.92;12.47;Europe/San_Marino
SN|Dakar;14.67;-17.43;Africa/Dakar
SO|Mogadishu;2.07;45.37;Africa/Mogadishu
SR|Paramaribo;5.83;-55.17;America/Paramaribo
SS|Juba;4.85;31.62;Africa/Juba
ST|Sao Tome;0.33;6.73;Africa/Sao_Tome
SV|El Salvador;13.7;-89.2;America/El_Salvador
SX|Lower Princes;18.05;-63.05;America/Lower_Princes
SY|Damascus;33.5;36.3;Asia/Damascus|Aleppo;36.2;37.13;Asia/Damascus|Homs;34.73;36.71;Asia/Damascus
SZ|Mbabane;-26.3;31.1;Africa/Mbabane
TC|Grand Turk;21.47;-71.13;America/Grand_Turk
TD|Ndjamena;12.12;15.05;Africa/Ndjamena
TG|Lome;6.13;1.22;Africa/Lome
TH|Bangkok;13.75;100.52;Asia/Bangkok
TJ|Dushanbe;38.58;68.8;Asia/Dushanbe
TK|Fakaofo;-9.37;-171.23;Pacific/Fakaofo
TL|Dili;-8.55;125.58;Asia/Dili
TM|Ashgabat;37.95;58.38;Asia/Ashgabat
TN|Tunis;36.8;10.18;Africa/Tunis|Sfax;34.74;10.76;Africa/Tunis
TO|Tongatapu;-21.13;-175.2;Pacific/Tongatapu
TR|Istanbul;41.02;28.97;Europe/Istanbul|Ankara;39.93;32.86;Europe/Istanbul|Izmir;38.42;27.14;Europe/Istanbul|Antalya;36.9;30.7;Europe/Istanbul|Bursa;40.19;29.06;Europe/Istanbul|Konya;37.87;32.48;Europe/Istanbul|Gaziantep;37.07;37.38;Europe/Istanbul|Diyarbakir;37.91;40.24;Europe/Istanbul
TT|Port of Spain;10.65;-61.52;America/Port_of_Spain
TV|Funafuti;-8.52;179.22;Pacific/Funafuti
TW|Taipei;25.05;121.5;Asia/Taipei
TZ|Dar es Salaam;-6.8;39.28;Africa/Dar_es_Salaam
UA|Simferopol;44.95;34.1;Europe/Simferopol|Kyiv;50.43;30.52;Europe/Kyiv
UG|Kampala;0.32;32.42;Africa/Kampala
US|New York;40.71;-74.01;America/New_York|Detroit;42.33;-83.05;America/Detroit|Louisville, Kentucky;38.25;-85.76;America/Kentucky/Louisville|Monticello, Kentucky;36.83;-84.85;America/Kentucky/Monticello|Indianapolis, Indiana;39.77;-86.16;America/Indiana/Indianapolis|Vincennes, Indiana;38.68;-87.53;America/Indiana/Vincennes|Winamac, Indiana;41.05;-86.6;America/Indiana/Winamac|Marengo, Indiana;38.38;-86.34;America/Indiana/Marengo|Petersburg, Indiana;38.49;-87.28;America/Indiana/Petersburg|Vevay, Indiana;38.75;-85.07;America/Indiana/Vevay|Chicago;41.85;-87.65;America/Chicago|Tell City, Indiana;37.95;-86.76;America/Indiana/Tell_City|Knox, Indiana;41.3;-86.62;America/Indiana/Knox|Menominee;45.11;-87.61;America/Menominee|Center, North Dakota;47.12;-101.3;America/North_Dakota/Center|New Salem, North Dakota;46.84;-101.41;America/North_Dakota/New_Salem|Beulah, North Dakota;47.26;-101.78;America/North_Dakota/Beulah|Denver;39.74;-104.98;America/Denver|Boise;43.61;-116.2;America/Boise|Phoenix;33.45;-112.07;America/Phoenix|Los Angeles;34.05;-118.24;America/Los_Angeles|Anchorage;61.22;-149.9;America/Anchorage|Juneau;58.3;-134.42;America/Juneau|Sitka;57.18;-135.3;America/Sitka|Metlakatla;55.13;-131.58;America/Metlakatla|Yakutat;59.55;-139.73;America/Yakutat|Nome;64.5;-165.41;America/Nome|Adak;51.88;-176.66;America/Adak|Honolulu;21.31;-157.86;Pacific/Honolulu|Houston;29.76;-95.37;America/Chicago|Dallas;32.78;-96.8;America/Chicago|Washington;38.91;-77.04;America/New_York|Atlanta;33.75;-84.39;America/New_York|Philadelphia;39.95;-75.17;America/New_York
UY|Montevideo;-34.91;-56.21;America/Montevideo
UZ|Samarkand;39.67;66.8;Asia/Samarkand|Tashkent;41.33;69.3;Asia/Tashkent|Bukhara;39.77;64.42;Asia/Tashkent
VA|Vatican;41.9;12.45;Europe/Vatican
VC|St Vincent;13.15;-61.23;America/St_Vincent
VE|Caracas;10.5;-66.93;America/Caracas
VG|Tortola;18.45;-64.62;America/Tortola
VI|St Thomas;18.35;-64.93;America/St_Thomas
VN|Ho Chi Minh;10.75;106.67;Asia/Ho_Chi_Minh
VU|Efate;-17.67;168.42;Pacific/Efate
WF|Wallis;-13.3;-176.17;Pacific/Wallis
WS|Apia;-13.83;-171.73;Pacific/Apia
YE|Aden;12.75;45.2;Asia/Aden|Sanaa;15.37;44.19;Asia/Aden
YT|Mayotte;-12.78;45.23;Indian/Mayotte
ZA|Johannesburg;-26.25;28;Africa/Johannesburg
ZM|Lusaka;-15.42;28.28;Africa/Lusaka
ZW|Harare;-17.83;31.05;Africa/Harare
`;
