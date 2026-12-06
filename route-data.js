// Real timetable of 12627 Karnataka Express (KSR Bengaluru -> New Delhi).
// Timings and distances: confirmtkt.com/train-schedule/12627 (fetched Nov 2026).
// Coordinates are approximate station locations, used only to search for nearby hospitals.
const TRAIN = { number: '12627', name: 'Karnataka Express', from: 'KSR Bengaluru', to: 'New Delhi' };

const STOPS = [
  ['SBC','KSR Bengaluru',null,'19:20',1,0,12.9781,77.5695],
  ['BNC','Bengaluru Cantt','19:31','19:32',1,5,12.9935,77.5980],
  ['YNK','Yelahanka Jn','20:00','20:02',1,27,13.1007,77.5963],
  ['HUP','Hindupur','21:06','21:08',1,111,13.8290,77.4910],
  ['PKD','Penukonda','21:34','21:35',1,148,14.0820,77.5960],
  ['SSPN','Sri Sathya Sai Prasanthi Nilayam','21:54','21:55',1,168,14.1670,77.8110],
  ['DMM','Dharmavaram Jn','22:40','22:45',1,201,14.4140,77.7210],
  ['ATP','Anantapur','23:13','23:15',1,235,14.6880,77.6050],
  ['GTL','Guntakal Jn','00:25','00:30',2,320,15.1710,77.3640],
  ['AD','Adoni','01:13','01:15',2,354,15.6280,77.2750],
  ['MALM','Mantralayam Road','02:03','02:05',2,395,15.9450,77.4170],
  ['RC','Raichur Jn','02:43','02:45',2,423,16.2050,77.3560],
  ['YG','Yadgir','03:38','03:40',2,492,16.7700,77.1380],
  ['WADI','Wadi Jn','04:40','04:45',2,531,17.0550,76.9900],
  ['KLBG','Kalaburagi','05:17','05:20',2,567,17.3297,76.8343],
  ['SUR','Solapur','07:10','07:15',2,680,17.6630,75.8930],
  ['KWV','Kurduvadi Jn','08:18','08:20',2,759,18.0920,75.4180],
  ['DD','Daund Jn','10:00','10:05',2,868,18.4640,74.5830],
  ['ANG','Ahmednagar','11:27','11:30',2,952,19.0890,74.7480],
  ['BAP','Belapur','12:38','12:40',2,1019,19.6080,74.6560],
  ['KPG','Kopargaon','13:37','13:40',2,1063,19.8830,74.4770],
  ['MMR','Manmad Jn','14:50','14:55',2,1105,20.2510,74.4380],
  ['JL','Jalgaon Jn','16:40','16:42',2,1265,21.0050,75.5630],
  ['BSL','Bhusaval Jn','17:10','17:15',2,1289,21.0440,75.7850],
  ['BAU','Burhanpur','18:03','18:05',2,1343,21.3090,76.2290],
  ['KNW','Khandwa Jn','19:17','19:20',2,1412,21.8240,76.3520],
  ['ET','Itarsi Jn','21:20','21:25',2,1596,22.6140,77.7620],
  ['BPL','Bhopal Jn','23:00','23:05',2,1694,23.2660,77.4130],
  ['BINA','Bina Jn','01:08','01:10',3,1832,24.1830,78.2000],
  ['VGLJ','Virangana Lakshmibai Jhansi','02:50','02:58',3,1985,25.4430,78.5650],
  ['GWL','Gwalior Jn','04:05','04:07',3,2082,26.2190,78.1840],
  ['AGC','Agra Cantt','05:35','05:40',3,2200,27.1580,77.9900],
  ['MTJ','Mathura Jn','06:20','06:25',3,2254,27.4870,77.6740],
  ['NZM','Hazrat Nizamuddin','08:33','08:35',3,2388,28.5880,77.2530],
  ['NDLS','New Delhi','09:00',null,3,2395,28.6430,77.2190],
].map(([code,name,arr,dep,day,km,lat,lon]) => ({ code,name,arr,dep,day,km,lat,lon }));

// minutes since departure from origin (day 1, 19:20)
function toMin(hhmm, day) { const [h,m] = hhmm.split(':').map(Number); return (day-1)*1440 + h*60 + m - (19*60+20); }
STOPS.forEach(s => { s.arrMin = s.arr ? toMin(s.arr, s.day) : 0; s.depMin = s.dep ? toMin(s.dep, s.day) : s.arrMin; });

module.exports = { TRAIN, STOPS };
