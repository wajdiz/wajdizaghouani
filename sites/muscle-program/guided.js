/* Guided interval workouts (station style): timers, 3D demo of each move, beeps for the last 5 seconds, voice cues.
   Uses window.MP3D from index.html: T3 (the 680 exercises) and D3SRC (Form check's 3D demo module). */
(function(){
'use strict';
const T3=(window.MP3D&&window.MP3D.T3)||[], D3SRC=(window.MP3D&&window.MP3D.D3SRC)||'https://wajdiz.github.io/form-check/js/demo3d.js';
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const KC='muscle-program-guided-custom', KL='muscle-program-guided-log', KO='muscle-program-guided-opts';
const read=(k,d)=>{try{const v=JSON.parse(localStorage.getItem(k));return v==null?d:v}catch(e){return d}};
const write=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}};
/* Exercises Form check can count with the camera (its 3D demo links). */
const FCSET=new Set(["bodyweight-squat","push-up","forward-lunge","glute-bridge","barbell-romanian-deadlift","dumbbell-curl","standing-dumbbell-overhead-press","dumbbell-lateral-raise","machine-seated-cable-row","lat-pulldown","machine-leg-press","machine-chest-press","cable-rope-pushdown","cable-rope-overhead-tricep-extension","cable-rope-face-pulls","cable-crossover-rear-delt-fly","machine-leg-extension","seated-leg-curl","machine-crunch","dumbbell-hammer-curl","dumbbell-incline-curl","diamond-push-ups","pause-squat","jump-squats","bodyweight-box-squat","cossack-squat","assisted-pistol-squat","burpee","tuck-jump","box-jump","broad-jump","high-knees-running","bodyweight-reverse-lunge","walking-lunge","bulgarian-split-squat","bodyweight-alternating-lateral-lunge","bodyweight-step-up","single-leg-step-down","skater-bound","wide-push-up","decline-push-up","incline-push-up","archer-push-up","bench-dips","bodyweight-knee-push-ups","push-up-plus","bear-crawl","pike-push-up","single-leg-glute-bridge","quadruped-bent-knee-hip-extension","fire-hydrants","frog-pump","bodyweight-hip-abduction","good-mornings","single-legged-romanian-deadlifts","supermans","pull-ups","chin-ups","wide-grip-pull-up","neutral-grip-pull-up","scapular-pull-up","inverted-row","towel-doorframe-row","prone-y-t-raises","crunches","bicycle-crunches","reverse-crunch","sit-up","v-up","bodyweight-russian-twist","lying-straight-leg-raise","dead-bug","hanging-knee-raises","mountain-climber","jumping-jack","barbell-squat","front-squat","barbell-box-squats","barbell-deadlift","sumo-deadlift","barbell-hip-thrust","barbell-glute-bridge","alternating-barbell-forward-lunges","barbell-split-squat","barbell-overhead-press","barbell-curl","barbell-bent-over-row","barbell-bench-press","barbell-incline-bench-press","barbell-close-grip-bench-press","barbell-skullcrusher","dumbbell-goblet-squat","dumbbell-squat","dumbbell-stiff-leg-deadlift","dumbbell-deadlift","dumbbell-alternating-forward-lunge","dumbbell-reverse-lunge","dumbbell-walking-lunges","dumbbell-bulgarian-split-squat","dumbbell-step-up-low","dumbbell-bench-press","dumbbell-incline-bench-press","floor-press","arnold-press","dumbbell-seated-overhead-press","dumbbell-front-raise","dumbbell-rear-delt-fly","dumbbell-single-arm-row","dumbbell-concentration-curl","dumbbell-preacher-curl","zottman-curl","dumbbell-tricep-kickback","dumbbell-seated-overhead-tricep-extension","cable-bar-curl","cable-bar-pushdown","cable-overhead-straight-bar-extensions","cable-low-single-arm-lateral-raise","cable-front-raise","cable-pull-through","kneeling-cable-crunch","cable-standing-single-arm-chest-press","narrow-pulldown","wide-grip-lat-pulldown","single-arm-lat-pulldown","kettlebell-goblet-squat","kettlebell-sumo-deadlift","kettlebell-romanian-deadlift","kettlebell-swing","two-arm-kettlebell-military-press","kettlebell-row","kettlebell-walking-lunges","band-squat","band-row","band-overhead-press","band-curl","band-lateral-raise","band-high-face-pull","band-kneeling-pulldown","band-good-morning","band-glute-bridge","machine-hack-squat","smith-machine-squat","smith-machine-bench-press","selectorized-overhead-press-machine","incline-machine-chest-press","machine-assisted-pull-up","landmine-t-bar-rows","lying-leg-curl","machine-preacher-curl","machine-back-extension","machine-lateral-raise","reverse-pec-deck"]);
const FC_ORIGIN='https://wajdiz.github.io', FC_URL=FC_ORIGIN+'/form-check/?embed=1';
const NAME={};for(const t of T3)NAME[t[0]]=t[1];
const nm=id=>NAME[id]||id;

/* focus: Cardio, HIIT, Tabata, Strength, Core, Mobility. equip: None, Dumbbells, Kettlebell, Bands, Suspension, Pull-up bar, Jump rope, Gym, Cardio machine.
   recov: breaks are easy active recovery (keep moving). */
const W=(id,name,focus,equip,level,work,rest,rounds,brk,ex,note,x)=>Object.assign({id,name,focus,equip,level,work,rest,rounds,brk,ex,note},x||{});
const R={recov:1};
const PRESETS=[
 // Cardio for VO2 max and heart health
 W('c44home','4x4 intervals at home','Cardio','None','Advanced',60,0,4,180,['high-knees-running','jumping-jack','mountain-climber','squat-thrusts'],'The Norwegian 4x4: four hard 4-minute blocks, each followed by 3 minutes of easy movement. One of the best-studied ways to raise VO2 max. Hard means you can only say a few words.',R),
 W('c44run','4x4 intervals, treadmill','Cardio','Cardio machine','Advanced',240,0,4,180,['running-intervals'],'Four 4-minute hard runs (or steep fast walks) with 3 minutes of easy walking between. Once or twice a week is enough for VO2 max.',R),
 W('c44bike','4x4 intervals, bike','Cardio','Cardio machine','Intermediate',240,0,4,180,['cycling-intervals'],'Four 4-minute hard efforts on the bike with 3 easy minutes between. Kind to the knees and back.',R),
 W('c44row','4x4 intervals, rower','Cardio','Cardio machine','Advanced',240,0,4,180,['rowing-intervals'],'Four 4-minute hard rows with 3 easy minutes between. Works legs, back and arms together.',R),
 W('c44ell','4x4 intervals, elliptical','Cardio','Cardio machine','Intermediate',240,0,4,180,['elliptical'],'The 4x4 on a low-impact machine: good if running hurts your joints.',R),
 W('cz2walk','Steady cardio: incline walk','Cardio','Cardio machine','Beginner',600,0,3,0,['incline-treadmill-walk'],'30 minutes at a pace where you can still talk in full sentences (zone 2). Regular steady cardio like this builds heart fitness and helps blood fats, mainly by raising HDL and lowering triglycerides. Aim for 150 minutes or more a week in total.'),
 W('cz2bike','Steady cardio: bike','Cardio','Cardio machine','Beginner',600,0,3,0,['steady-state-ride'],'30 minutes of easy-to-moderate cycling where you can still talk. Builds the aerobic base that intervals sit on.'),
 W('cz2ell','Steady cardio: elliptical','Cardio','Cardio machine','Beginner',600,0,3,0,['elliptical'],'30 minutes at talking pace, no impact on the joints.'),
 W('cz2row','Steady cardio: rower','Cardio','Cardio machine','Intermediate',600,0,3,0,['steady-state-rowing-machine'],'30 minutes of steady rowing at talking pace. Keep the stroke long and smooth.'),
 W('cz2stair','Steady cardio: stair climber','Cardio','Cardio machine','Intermediate',600,0,2,0,['stair-climber'],'20 minutes on the stair climber at a pace you can hold. Hands light on the rails.'),
 W('cz2home','Steady cardio at home, low impact','Cardio','None','Beginner',60,0,5,0,['step-up-with-knee-drive','shadow-boxing','heel-and-toe-walks','bodyweight-squat','walking-knee-hugs','bodyweight-alternating-lateral-lunge'],'30 minutes of non-stop easy movement with no jumping. Keep a pace where you can talk. A stair or a low step is enough for the step-ups.'),
 W('cbox','Shadow boxing cardio','Cardio','None','Beginner',45,15,4,60,['shadow-boxing','jumping-jack','shadow-boxing','bodyweight-squat','shadow-boxing','mountain-climber'],'Punch, move your feet, keep the hands up. Easy to start, hard to stop.'),
 W('crun','Running 30/30','Cardio','Cardio machine','Intermediate',30,0,12,30,['treadmill-run'],'12 fast 30-second runs with 30 seconds of walking between. A simple VO2 max session if 4-minute blocks feel too long.',R),
 W('cbike','Bike sprints','Cardio','Cardio machine','Advanced',20,0,10,40,['cycling-sprint'],'10 all-out 20-second sprints with 40 easy seconds between.',R),
 W('cair','Air bike intervals','Cardio','Cardio machine','Advanced',30,0,8,60,['assault-bike'],'8 hard 30-second efforts on the air bike with a minute of easy pedalling between.',R),
 W('cerg','Ski erg intervals','Cardio','Cardio machine','Intermediate',45,0,10,45,['ski-erg'],'10 rounds of 45 seconds hard, 45 seconds easy. Pull with the whole body, hinge at the hips.',R),
 W('cmix','Cardio machine mix','Cardio','Cardio machine','Intermediate',180,60,2,120,['treadmill-run','rowing-intervals','assault-bike','ski-erg'],'Three hard minutes on each machine, twice round. Move between machines during the rest.'),
 W('crope','Jump rope intervals','Cardio','Jump rope','Intermediate',45,0,10,15,['jump-rope'],'10 rounds of 45 seconds skipping, 15 seconds rest. Small jumps, soft knees, turn the rope with the wrists.',R),
 W('cropemix','Jump rope and core','Cardio','Jump rope','Intermediate',40,20,3,60,['jump-rope','dead-bug','jump-rope','front-plank-on-elbows','jump-rope','bicycle-crunches'],'Skipping for the heart, with core work in between to catch your breath.'),
 W('cgym','Gym cardio circuit','Cardio','Gym','Advanced',45,15,3,90,['rowing-sprint','battle-ropes','assault-bike','sled-push-pull','ski-erg','box-jump'],'A hard conditioning circuit on the gym\'s cardio kit. Big efforts, short rests.'),
 // HIIT (station style)
 W('burn','Full body burner','HIIT','None','Intermediate',45,15,3,60,['jumping-jack','bodyweight-squat','push-up','mountain-climber','bodyweight-reverse-lunge','glute-bridge','burpee','high-knees-running','front-plank-on-elbows'],'No equipment. Cardio, strength and core mixed.'),
 W('hbeg','Beginner HIIT','HIIT','None','Beginner',30,30,2,60,['jumping-jack','bodyweight-box-squat','incline-push-up','glute-bridge','bird-dog','bodyweight-reverse-lunge','dead-bug','front-plank-on-elbows'],'Easy to start: no jumping beyond jumping jacks, and as much rest as work. A chair helps for the box squat and incline push-up.'),
 W('easy','Low impact, joint friendly','HIIT','None','Beginner',40,20,2,60,['bodyweight-box-squat','incline-push-up','glute-bridge','bodyweight-step-up','dead-bug','bodyweight-reverse-lunge','supermans','wall-sit'],'No jumping. Good for a first try or a lighter day.'),
 W('legs','Lower body intervals','HIIT','None','Intermediate',40,20,3,60,['jump-squats','bodyweight-reverse-lunge','glute-bridge','skater-bound','wall-sit','bodyweight-alternating-lateral-lunge','tuck-jump','single-leg-glute-bridge'],'No equipment. Legs and glutes, with some jumping.'),
 W('hplyo','Athletic jumps','HIIT','None','Advanced',30,30,3,90,['broad-jump','skater-bound','tuck-jump','pogo-hops','single-leg-hop','burpee','vertical-jump','squat-thrusts'],'Power and speed. Land softly and quietly. Stop if your knees or Achilles complain.'),
 W('hcore','Cardio and core','HIIT','None','Intermediate',40,20,3,60,['high-knees-running','v-up','mountain-climber','bicycle-crunches','burpee','hollow-body-hold','skater-bound','elbow-side-plank'],'Each cardio burst is followed by a core move, so you keep working while your heart rate settles.'),
 W('hpush','Push-ups, dips and cardio','HIIT','None','Intermediate',40,20,3,60,['push-up','jumping-jack','bench-dips','mountain-climber','pike-push-up','high-knees-running','diamond-push-ups','burpee'],'Muscle for chest, shoulders and triceps, with cardio between. A chair or bench for the dips.'),
 W('hdb','Dumbbell HIIT','HIIT','Dumbbells','Intermediate',40,20,3,60,['dumbbell-thruster','dumbbell-reverse-lunge','dumbbell-single-arm-row','burpee','dumbbell-goblet-squat','standing-dumbbell-overhead-press','mountain-climber','dumbbell-stiff-leg-deadlift'],'One pair of dumbbells. Pick a weight you can move well for the whole interval.'),
 W('hkb','Kettlebell HIIT','HIIT','Kettlebell','Intermediate',40,20,3,60,['kettlebell-swing','kettlebell-goblet-squat','kettlebell-push-press','kettlebell-renegade-rows','kettlebell-thruster','kettlebell-romanian-deadlift','mountain-climber','kettlebell-halo'],'One kettlebell. Swings drive the heart rate, the rest build strength.'),
 W('hgym','Gym conditioning, F45 style','HIIT','Gym','Advanced',45,15,3,90,['assault-bike','wall-ball','battle-ropes','kettlebell-swing','rowing-sprint','sled-push-pull','box-jump','ski-erg'],'Stations across the gym. Set everything up before you start.'),
 W('hsusp','Suspension trainer circuit','HIIT','Suspension','Intermediate',40,20,3,60,['suspension-squat-row','suspension-chest-press','suspension-row','suspension-lunge','suspension-mountain-climber','suspension-hamstring-curl','suspension-knee-tuck','suspension-y-raise'],'TRX-style straps. Walk your feet forward to make each move harder.'),
 W('hband','Resistance band circuit','HIIT','Bands','Beginner',40,20,3,60,['band-squat','band-row','band-overhead-press','band-romanian-deadlift','band-curl','band-tricep-kickbacks','band-glute-bridge','band-wood-chopper'],'Long resistance bands. Good for home or travel.'),
 // More station workouts at home
 W('h20','20-minute express','HIIT','None','Intermediate',40,20,2,60,['burpee','push-up','jump-squats','bicycle-crunches','mountain-climber','bench-dips','skater-bound','front-plank-on-elbows','high-knees-running','glute-bridge'],'Ten stations, twice round. Quick and complete.'),
 W('h45','45-minute marathon','HIIT','None','Advanced',45,15,3,90,['jumping-jack','bulgarian-split-squat','push-up','mountain-climber','single-legged-romanian-deadlifts','bench-dips','burpee','v-up','skater-bound','pike-push-up','tuck-jump','elbow-side-plank','high-knees-running','cossack-squat','diamond-push-ups','hollow-body-hold'],'Sixteen stations, three rounds: a long session in the spirit of an F45 class.'),
 W('hpyr','Pyramid burner','HIIT','None','Intermediate',30,15,4,60,['squat-thrusts','bodyweight-squat','push-up','reverse-crunch','high-knees-running','walking-lunge','bear-crawl','bird-dog'],'Short intervals, four rounds. Try to keep the same pace in round four as in round one.'),
 W('hhotel','Hotel room workout','HIIT','None','Beginner',40,20,3,60,['bodyweight-squat','incline-push-up','bodyweight-reverse-lunge','bench-dips','glute-bridge','dead-bug','jumping-jack','front-plank-on-elbows'],'Quiet enough for a hotel room: a bed or chair is all you need.'),
 W('hquiet','No-jump apartment HIIT','HIIT','None','Intermediate',40,20,3,60,['squat-thrusts','shadow-boxing','bodyweight-alternating-reverse-lunges','push-up','mountain-climber','cossack-squat','bear-crawl','bicycle-crunches'],'Hard, but with no jumping, so the neighbours stay happy.'),
 W('hcard','Deck of moves','HIIT','None','Intermediate',35,15,3,60,['burpee','wide-push-up','jump-squats','supermans','skater-bound','decline-push-up','mountain-climber','single-leg-glute-bridge','tuck-jump','v-up'],'Ten different moves so no muscle gets bored.'),
 W('hboxing','Fight conditioning','HIIT','None','Intermediate',60,15,3,60,['shadow-boxing','squat-thrusts','shadow-boxing','push-up','shadow-boxing','bicycle-crunches'],'One-minute boxing rounds with strength and core between.'),
 W('hrun','Run and bodyweight','HIIT','Cardio machine','Intermediate',60,15,3,60,['treadmill-run','push-up','treadmill-run','bodyweight-reverse-lunge','treadmill-run','front-plank-on-elbows'],'Treadmill runs alternating with floor work, as in a hybrid class.'),
 W('hrow','Row and bodyweight','HIIT','Cardio machine','Intermediate',60,15,3,60,['rowing-intervals','push-up','rowing-intervals','jump-squats','rowing-intervals','v-up'],'Rower intervals alternating with floor work.'),
 W('hdbcore','Dumbbells and core','HIIT','Dumbbells','Intermediate',40,20,3,60,['dumbbell-goblet-squat','dead-bug','standing-dumbbell-overhead-press','bicycle-crunches','dumbbell-reverse-lunge','front-plank-on-elbows','dumbbell-single-arm-row','reverse-crunch'],'Every dumbbell move is followed by a core move.'),
 W('tpush','Tabata: push-up challenge','Tabata','None','Advanced',20,10,4,60,['push-up','high-knees-running','wide-push-up','jumping-jack','diamond-push-ups','mountain-climber'],'Push-up variations alternating with cardio. Drop to the knees when form slips.'),
 W('tquick','Tabata 12','Tabata','None','Intermediate',20,10,4,60,['burpee','front-plank-on-elbows','jump-squats','bicycle-crunches'],'Two Tabata blocks, about 12 minutes in all.'),
 // Short workouts: 4 to 15 minutes
 W('s7','7-minute workout','HIIT','None','Beginner',30,10,1,0,['jumping-jack','wall-sit','push-up','crunches','bodyweight-step-up','bodyweight-squat','bench-dips','front-plank-on-elbows','high-knees-running','forward-lunge','push-up','elbow-side-plank'],'The classic 12 moves, 30 seconds each with 10 seconds to switch. A chair for step-ups and dips.'),
 W('s5wake','5-minute wake-up','Mobility','None','Beginner',30,0,1,0,['arm-circles-front-back','cat-camel','bodyweight-squat','worlds-greatest-stretch','hip-circles','walking-knee-hugs','jumping-jack','open-book-rotation','leg-swings-front-to-back','bodyweight-squat-to-stand'],'Five minutes to start the day moving. No sweat needed.'),
 W('s5card','5-minute cardio blast','Cardio','None','Intermediate',40,20,1,0,['jumping-jack','high-knees-running','mountain-climber','skater-bound','burpee'],'Five hard minutes when you have no time. Gets the heart rate up fast.'),
 W('s4tab','4-minute Tabata','Tabata','None','Intermediate',20,10,4,0,['burpee','mountain-climber'],'One true Tabata block: 8 rounds of 20 seconds all-out, 10 seconds rest.'),
 W('s4tabjs','4-minute Tabata: squats','Tabata','None','Beginner',20,10,4,0,['jump-squats','bodyweight-squat'],'Jump squats and plain squats in turn. Swap the jumps for plain squats if your knees prefer.'),
 W('s8tabcore','8-minute Tabata abs','Tabata','None','Intermediate',20,10,4,30,['v-up','front-plank-on-elbows','bicycle-crunches','hollow-body-hold'],'Two Tabata blocks of core only.'),
 W('s10abs','10-minute abs','Core','None','Beginner',40,20,1,0,['crunches','dead-bug','reverse-crunch','bird-dog','bicycle-crunches','front-plank-on-elbows','elbow-side-plank','elbow-side-plank','glute-bridge','hollow-body-hold'],'Ten core moves, once through.'),
 W('s10push','10-minute push-ups and dips','Strength','None','Intermediate',40,20,2,30,['push-up','bench-dips','pike-push-up','diamond-push-ups','wide-push-up'],'Chest, shoulders and triceps in ten minutes. A chair for the dips.'),
 W('s10legs','10-minute legs','Strength','None','Intermediate',40,20,2,30,['bodyweight-squat','bodyweight-reverse-lunge','glute-bridge','wall-sit','bodyweight-alternating-lateral-lunge'],'Quick legs and glutes with no equipment.'),
 W('s10full','10-minute full body','HIIT','None','Intermediate',40,20,2,30,['burpee','push-up','jump-squats','mountain-climber','front-plank-on-elbows'],'Five moves, twice round. A full workout in ten minutes.'),
 W('s10low','10-minute low impact','HIIT','None','Beginner',40,20,2,30,['bodyweight-squat','incline-push-up','shadow-boxing','glute-bridge','dead-bug'],'No jumping, easy on the joints, still gets you warm.'),
 W('s12card','12-minute cardio and core','Cardio','None','Intermediate',40,20,2,30,['high-knees-running','bicycle-crunches','jumping-jack','mountain-climber','skater-bound','dead-bug'],'Cardio bursts with core work in between.'),
 W('s12db','12-minute dumbbells','Strength','Dumbbells','Intermediate',40,20,2,30,['dumbbell-thruster','dumbbell-single-arm-row','dumbbell-goblet-squat','floor-press','dumbbell-reverse-lunge','dumbbell-curl'],'A quick dumbbell session for busy days.'),
 W('s12kb','12-minute kettlebell','HIIT','Kettlebell','Intermediate',40,20,2,30,['kettlebell-swing','kettlebell-goblet-squat','kettlebell-push-press','kettlebell-row','kettlebell-halo','kettlebell-swing'],'Short and sweaty with one kettlebell.'),
 W('s15tab','15-minute Tabata mix','Tabata','None','Intermediate',20,10,4,30,['jump-squats','push-up','high-knees-running','bicycle-crunches','burpee','front-plank-on-elbows'],'Three Tabata blocks: legs and push-ups, cardio and core, burpees and plank.'),
 W('s15band','15-minute bands','Strength','Bands','Beginner',40,20,2,45,['band-squat','band-row','band-overhead-press','band-pull-through','band-curl','band-tricep-kickbacks','band-hip-abduction'],'A light full-body session with bands.'),
 W('s15rope','15-minute jump rope','Cardio','Jump rope','Intermediate',60,0,1,0,['jump-rope','jumping-jack','jump-rope','mountain-climber','jump-rope','squat-thrusts','jump-rope','high-knees-running','jump-rope','burpee','jump-rope','bicycle-crunches','jump-rope','skater-bound','jump-rope'],'Fifteen non-stop minutes: skipping every other minute.'),
 W('s10bike','10-minute bike intervals','Cardio','Cardio machine','Intermediate',30,0,8,30,['cycling-intervals'],'Eight 30-second hard efforts with 30 easy seconds between.',R),
 W('s10row','10-minute row sprints','Cardio','Cardio machine','Advanced',20,0,10,40,['rowing-sprint'],'Ten 20-second sprints with 40 easy seconds between.',R),
 W('s15walk','15-minute brisk walk','Cardio','Cardio machine','Beginner',300,0,3,0,['incline-treadmill-walk'],'A brisk walk that counts toward your 150 heart-health minutes a week.'),
 W('s10stretch','10-minute stretch','Mobility','None','Beginner',60,0,1,0,['cat-camel','worlds-greatest-stretch','half-kneeling-hip-flexor-rock','adductor-groin-stretch','spiderman-stretch','open-book-rotation','90-90-hip-switches','quadruped-thoracic-rotation','standing-wall-shoulder-opening-stretch','seated-shoulder-rolls-scapular-retraction'],'Slow stretching for after a workout or before bed.'),
 W('s6desk','Desk break','Mobility','None','Beginner',30,0,1,0,['seated-chin-tuck-neck-retraction','seated-shoulder-rolls-scapular-retraction','seated-wrist-extensor-stretch','seated-wrist-flexor-stretch','bodyweight-squat-to-stand','standing-wall-shoulder-opening-stretch','hip-circles','arm-circles-front-back','bodyweight-squat','walking-knee-hugs','seated-pelvic-tilt-anterior-posterior','single-leg-balance'],'Six minutes to undo sitting. Good between meetings.'),
 // More variety, 15 to 30 minutes
 W('hemom','Every minute on the minute','HIIT','None','Intermediate',45,15,4,60,['burpee','push-up','jump-squats','v-up','mountain-climber'],'45 seconds of work at the top of each minute, 15 seconds to breathe.'),
 W('hladder','Up the ladder','HIIT','None','Advanced',50,10,3,90,['squat-thrusts','decline-push-up','jump-squats','archer-push-up','tuck-jump','hollow-body-hold'],'Long 50-second stations with only 10 seconds to switch.'),
 W('hglute','Glutes and core','Strength','None','Beginner',40,20,3,60,['glute-bridge','dead-bug','fire-hydrants','bird-dog','single-leg-glute-bridge','front-plank-on-elbows','bodyweight-hip-abduction','frog-pump'],'Floor work for glutes and the deep core. Kind to the back.'),
 W('hback','Back and posture','Strength','None','Beginner',40,20,3,60,['supermans','prone-y-t-raises','bird-dog','towel-doorframe-row','glute-bridge','dead-bug'],'For people who sit all day: back, shoulders and hips.'),
 W('hcardiofull','Cardio, core and push','HIIT','None','Advanced',40,15,3,60,['burpee','v-up','push-up','skater-bound','hollow-body-hold','bench-dips','tuck-jump','bicycle-crunches','diamond-push-ups'],'Cardio, core and muscle on rotation.'),
 W('hsprint','Sprint and plank','Cardio','None','Advanced',30,30,4,60,['high-knees-running','front-plank-on-elbows','skater-bound','elbow-side-plank','mountain-climber','hollow-body-hold'],'Sprint-style bursts on the spot, with a plank to recover.'),
 W('hcircuitdb','Dumbbell total body','Strength','Dumbbells','Advanced',45,15,3,90,['dumbbell-thruster','dumbbell-bulgarian-split-squat','dumbbell-single-arm-row','floor-press','dumbbell-stiff-leg-deadlift','arnold-press','dumbbell-walking-lunges','zottman-curl','dumbbell-tricep-kickback','bicycle-crunches'],'Ten dumbbell stations, three rounds.'),
 W('hkbflow','Kettlebell flow','HIIT','Kettlebell','Advanced',45,15,3,60,['kettlebell-swing','kettlebell-turkish-get-up','kettlebell-goblet-squat','kettlebell-windmill','kettlebell-push-press','kettlebell-renegade-rows'],'Harder kettlebell skills. Learn the get-up slowly first.'),
 W('hsuspc','Suspension cardio','HIIT','Suspension','Advanced',40,20,3,60,['suspension-burpee','suspension-squat-row','suspension-sprinter-start','suspension-atomic-push-up','suspension-assisted-jump-squat','suspension-power-pull'],'Explosive moves on the straps.'),
 W('hgymstr','Gym strength and cardio','HIIT','Gym','Intermediate',45,15,3,90,['rowing-intervals','machine-leg-press','assault-bike','lat-pulldown','ski-erg','machine-chest-press','battle-ropes','kneeling-cable-crunch'],'Machines for muscle, cardio kit between.'),
 W('cz2long','Long steady ride','Cardio','Cardio machine','Intermediate',900,0,3,0,['steady-state-ride'],'45 minutes at talking pace: the biggest single dose of heart-health cardio here.'),
 W('cpyr','Cardio pyramid, bike','Cardio','Cardio machine','Intermediate',60,0,6,60,['cycling-intervals'],'Six one-minute hard efforts with a minute easy between.',R),
 // Extra variety for every type and length
 W('c6home','6-minute heart pumper','Cardio','None','Beginner',45,15,1,0,['jumping-jack','shadow-boxing','high-knees-running','bodyweight-squat','step-up-with-knee-drive','shadow-boxing'],'Six quick minutes to get the heart going. A step or stair for the step-ups.'),
 W('c8nojump','8-minute cardio, no jumping','Cardio','None','Beginner',50,10,1,0,['shadow-boxing','step-up-with-knee-drive','bodyweight-alternating-lateral-lunge','squat-thrusts','walking-knee-hugs','shadow-boxing','heel-and-toe-walks','bodyweight-squat'],'Cardio that is quiet and kind to the knees.'),
 W('c9vo2','9-minute VO2 burner','Cardio','None','Advanced',40,20,1,0,['burpee','high-knees-running','skater-bound','tuck-jump','mountain-climber','squat-thrusts','jump-squats','burpee','high-knees-running'],'Nine all-out minutes. Push each interval so you can only say a few words.'),
 W('c8rope','8-minute jump rope','Cardio','Jump rope','Intermediate',30,0,8,30,['jump-rope'],'Eight 30-second rounds of skipping with 30 seconds rest.',R),
 W('c15home','15-minute cardio at home','Cardio','None','Intermediate',45,15,3,0,['jumping-jack','high-knees-running','mountain-climber','skater-bound','shadow-boxing'],'Three non-stop rounds of five cardio moves.'),
 W('c12stairs','12-minute stair cardio','Cardio','None','Intermediate',60,30,2,60,['step-up-with-knee-drive','bodyweight-squat','step-up-with-knee-drive','shadow-boxing'],'Stairs or a sturdy step at home, with squats and boxing between.'),
 W('c18easy','18-minute easy cardio at home','Cardio','None','Beginner',60,0,2,0,['shadow-boxing','heel-and-toe-walks','step-up-with-knee-drive','walking-knee-hugs','bodyweight-squat','bodyweight-alternating-lateral-lunge','shadow-boxing','bodyweight-squat-to-stand','heel-and-toe-walks'],'Gentle steady movement at talking pace. Good for heart health on easy days.'),
 W('c40home','40-minute cardio at home','Cardio','None','Intermediate',60,0,4,60,['jumping-jack','shadow-boxing','high-knees-running','bodyweight-alternating-lateral-lunge','mountain-climber','step-up-with-knee-drive','skater-bound','shadow-boxing','squat-thrusts','walking-knee-hugs'],'A long home session: ten minutes per round, mixing harder and easier moves so you can keep going.'),
 W('c45walk','45-minute incline walk','Cardio','Cardio machine','Beginner',900,0,3,0,['incline-treadmill-walk'],'A long brisk walk on an incline. Easy on the joints, big on heart-health minutes.'),
 W('h8fast','8-minute HIIT','HIIT','None','Intermediate',30,10,2,20,['burpee','push-up','jump-squats','mountain-climber','v-up','skater-bound'],'Six moves, twice round, almost no rest.'),
 W('h6beg','6-minute beginner HIIT','HIIT','None','Beginner',30,15,2,15,['jumping-jack','bodyweight-squat','incline-push-up','dead-bug'],'A first taste of interval training.'),
 W('h9db','9-minute dumbbell HIIT','HIIT','Dumbbells','Intermediate',40,20,1,0,['dumbbell-thruster','dumbbell-reverse-lunge','dumbbell-single-arm-row','mountain-climber','dumbbell-goblet-squat','standing-dumbbell-overhead-press','burpee','dumbbell-stiff-leg-deadlift','bicycle-crunches'],'Nine stations, once through.'),
 W('h8kb','8-minute kettlebell','HIIT','Kettlebell','Intermediate',30,15,2,30,['kettlebell-swing','kettlebell-goblet-squat','kettlebell-push-press','kettlebell-swing','kettlebell-row'],'Swing-heavy and short.'),
 W('h40class','40-minute full class','HIIT','None','Intermediate',45,15,3,90,['jumping-jack','bodyweight-squat','push-up','mountain-climber','bodyweight-reverse-lunge','bench-dips','burpee','glute-bridge','high-knees-running','pike-push-up','skater-bound','v-up','wall-sit','front-plank-on-elbows'],'Fourteen stations, three laps: a full class at home.'),
 W('hgym40','40-minute gym class','HIIT','Gym','Advanced',45,15,4,90,['rowing-intervals','kettlebell-swing','machine-leg-press','battle-ropes','lat-pulldown','assault-bike','wall-ball','ski-erg','kneeling-cable-crunch'],'Nine stations, four laps, F45 style.'),
 W('t24','Tabata 24','Tabata','None','Intermediate',20,10,4,60,['jump-squats','push-up','high-knees-running','front-plank-on-elbows','burpee','bench-dips','mountain-climber','v-up','skater-bound','diamond-push-ups','squat-thrusts','bicycle-crunches'],'Six Tabata pairs: cardio with muscle or core every time.'),
 W('t30','Tabata 30, advanced','Tabata','None','Advanced',20,10,5,60,['burpee','decline-push-up','tuck-jump','hollow-body-hold','skater-bound','archer-push-up','jump-squats','v-up','mountain-climber','bench-dips','squat-thrusts','rkc-plank'],'Five rounds of twelve hard moves.'),
 W('t40','Tabata marathon','Tabata','None','Advanced',20,10,5,60,['burpee','push-up','jump-squats','front-plank-on-elbows','high-knees-running','bench-dips','skater-bound','bicycle-crunches','mountain-climber','pike-push-up','tuck-jump','v-up','squat-thrusts','diamond-push-ups','jumping-jack','hollow-body-hold'],'Over 40 minutes of 20 on, 10 off. For fit days only.'),
 W('tcard8','8-minute Tabata cardio','Tabata','None','Intermediate',20,10,4,30,['high-knees-running','jumping-jack','skater-bound','mountain-climber'],'Two cardio-only Tabata blocks.'),
 W('st8up','8-minute upper body','Strength','None','Intermediate',40,20,1,0,['push-up','bench-dips','pike-push-up','wide-push-up','diamond-push-ups','supermans','prone-y-t-raises','decline-push-up'],'Push-ups, dips and back work in eight minutes. A chair for dips.'),
 W('st8legs','8-minute legs','Strength','None','Intermediate',40,20,1,0,['bodyweight-squat','bulgarian-split-squat','glute-bridge','cossack-squat','wall-sit','single-leg-glute-bridge','bodyweight-alternating-lateral-lunge','single-leg-standing-calf-raise'],'A fast leg burn with no equipment.'),
 W('st9db','9-minute dumbbell strength','Strength','Dumbbells','Beginner',40,20,1,0,['dumbbell-goblet-squat','floor-press','dumbbell-single-arm-row','dumbbell-reverse-lunge','standing-dumbbell-overhead-press','dumbbell-stiff-leg-deadlift','dumbbell-curl','dumbbell-tricep-kickback','dead-bug'],'Every major muscle once.'),
 W('st6glute','6-minute glutes','Strength','None','Beginner',40,20,1,0,['glute-bridge','fire-hydrants','frog-pump','quadruped-bent-knee-hip-extension','bodyweight-hip-abduction','single-leg-glute-bridge'],'Quiet floor work for the glutes.'),
 W('st40bw','40-minute bodyweight strength','Strength','None','Advanced',45,15,4,90,['push-up','bulgarian-split-squat','bench-dips','single-legged-romanian-deadlifts','pike-push-up','cossack-squat','diamond-push-ups','single-leg-glute-bridge','supermans','hollow-body-hold'],'A long, hard bodyweight session for real muscle.'),
 W('st40db','40-minute dumbbell strength','Strength','Dumbbells','Intermediate',45,30,3,90,['dumbbell-goblet-squat','floor-press','dumbbell-single-arm-row','dumbbell-bulgarian-split-squat','arnold-press','dumbbell-stiff-leg-deadlift','dumbbell-rear-delt-fly','dumbbell-hammer-curl','dumbbell-tricep-kickback','dead-bug'],'Slower, heavier dumbbell work with longer rest.'),
 W('co5plank','5-minute plank challenge','Core','None','Intermediate',45,15,1,0,['front-plank-on-elbows','elbow-side-plank','elbow-side-plank','hollow-body-hold','rkc-plank'],'Five holds. Brace hard, breathe steadily.'),
 W('co6back','6-minute back-friendly core','Core','None','Beginner',40,20,1,0,['dead-bug','bird-dog','glute-bridge','front-plank-on-elbows','elbow-side-plank','elbow-side-plank'],'Core moves that protect the lower back.'),
 W('co8','8-minute abs','Core','None','Intermediate',40,20,1,0,['crunches','reverse-crunch','bicycle-crunches','v-up','bodyweight-russian-twist','hollow-body-hold','front-plank-on-elbows','mountain-climber'],'Eight ab moves, once through.'),
 W('co15adv','15-minute core, advanced','Core','None','Advanced',40,15,3,45,['v-up','body-saw','bicycle-crunches','copenhagen-plank','hollow-body-hold'],'Hard core work, three rounds.'),
 W('co25','25-minute core and cardio','Core','None','Intermediate',40,20,3,60,['high-knees-running','dead-bug','mountain-climber','bicycle-crunches','jumping-jack','front-plank-on-elbows','skater-bound','reverse-crunch'],'Core-focused, with cardio bursts to keep the heart rate up.'),
 W('co12band','12-minute core with a band','Core','Bands','Intermediate',40,20,2,30,['band-wood-chopper','dead-bug','pallof-press','bird-dog','front-plank-on-elbows','bicycle-crunches'],'Anti-rotation and twisting work with a long band.'),
 W('mob15','15-minute hips and back','Mobility','None','Beginner',60,0,1,0,['cat-camel','90-90-hip-switches','half-kneeling-hip-flexor-rock','worlds-greatest-stretch','adductor-groin-stretch','open-book-rotation','spiderman-stretch','quadruped-thoracic-rotation','frog-rock-backs','hip-circles','seated-pelvic-tilt-anterior-posterior','leg-swings-front-to-back','bird-dog','glute-bridge','cat-camel'],'For stiff hips and lower back.'),
 W('mob20','20-minute full stretch','Mobility','None','Beginner',60,0,2,0,['cat-camel','worlds-greatest-stretch','half-kneeling-hip-flexor-rock','adductor-groin-stretch','spiderman-stretch','open-book-rotation','90-90-hip-switches','standing-wall-shoulder-opening-stretch','quadruped-thoracic-rotation','seated-shoulder-rolls-scapular-retraction'],'Two slow laps of ten stretches. Ideal on rest days.'),
 W('mob8shoulder','8-minute shoulders and neck','Mobility','None','Beginner',40,0,1,0,['arm-circles-front-back','seated-shoulder-rolls-scapular-retraction','seated-chin-tuck-neck-retraction','seated-lateral-neck-flexion-hold','standing-wall-shoulder-opening-stretch','open-book-rotation','prone-y-t-raises','quadruped-thoracic-rotation','cat-camel','seated-wrist-extensor-stretch','seated-wrist-flexor-stretch','arm-circles-front-back'],'For desk shoulders and a tight neck.'),
 W('mob12run','12-minute runner\'s mobility','Mobility','None','Beginner',60,0,1,0,['leg-swings-front-to-back','hip-circles','walking-knee-hugs','half-kneeling-hip-flexor-rock','adductor-groin-stretch','spiderman-stretch','knee-to-wall-ankle-dorsiflexion-test','seated-ankle-circles','worlds-greatest-stretch','90-90-hip-switches','single-leg-balance','heel-and-toe-walks'],'Hips, ankles and balance for runners and walkers.'),
 // Tabata: 20 seconds work, 10 seconds rest, alternating two moves
 W('tcc','Tabata: cardio and core','Tabata','None','Intermediate',20,10,4,60,['jump-squats','front-plank-on-elbows','high-knees-running','bicycle-crunches','mountain-climber','v-up','burpee','dead-bug'],'Tabata timing: 20 seconds all-out, 10 seconds rest. A cardio move alternates with a core move, four times round, so each block is 4 minutes.'),
 W('tcm','Tabata: cardio and muscle','Tabata','None','Intermediate',20,10,4,60,['burpee','push-up','skater-bound','bench-dips','jumping-jack','pike-push-up','squat-thrusts','diamond-push-ups'],'20 seconds on, 10 off. Cardio alternates with push-ups and dips for chest, shoulders and triceps. A chair or bench for the dips.'),
 W('tfull','Tabata: full body','Tabata','None','Advanced',20,10,4,60,['burpee','hollow-body-hold','jump-squats','push-up','mountain-climber','single-leg-glute-bridge','tuck-jump','bench-dips'],'Cardio, core and muscle in one hard 20-minute session.'),
 W('tbeg','Tabata for beginners','Tabata','None','Beginner',20,10,3,90,['jumping-jack','dead-bug','bodyweight-squat','incline-push-up','high-knees-running','glute-bridge'],'The same 20/10 timing with gentler moves and fewer rounds.'),
 W('tlegs','Tabata: legs and core','Tabata','None','Advanced',20,10,4,60,['jump-squats','hollow-body-hold','skater-bound','reverse-crunch','bodyweight-alternating-reverse-lunges','elbow-side-plank','pogo-hops','v-up'],'Leg power alternating with core holds.'),
 W('tkb','Tabata: kettlebell','Tabata','Kettlebell','Intermediate',20,10,4,60,['kettlebell-swing','front-plank-on-elbows','kettlebell-goblet-squat','push-up','kettlebell-thruster','dead-bug'],'Kettlebell moves alternate with bodyweight core and push-ups.'),
 W('tdb','Tabata: dumbbells','Tabata','Dumbbells','Intermediate',20,10,4,60,['dumbbell-thruster','bicycle-crunches','dumbbell-reverse-lunge','push-up','dumbbell-single-arm-row','mountain-climber'],'Dumbbell work alternating with core and push-ups.'),
 W('trope','Tabata: jump rope and core','Tabata','Jump rope','Intermediate',20,10,4,60,['jump-rope','front-plank-on-elbows','jump-rope','bicycle-crunches','jump-rope','hollow-body-hold'],'Skipping alternating with core.'),
 // Strength, mostly bodyweight
 W('upper','Upper body, no equipment','Strength','None','Intermediate',40,20,3,60,['push-up','pike-push-up','bench-dips','supermans','wide-push-up','prone-y-t-raises','diamond-push-ups','bear-crawl'],'Push-ups, dips on a bench or chair, and back work on the floor.'),
 W('sbeg','Bodyweight strength, beginner','Strength','None','Beginner',40,20,2,60,['bodyweight-box-squat','bodyweight-knee-push-ups','glute-bridge','towel-doorframe-row','bodyweight-reverse-lunge','bird-dog','wall-sit','dead-bug'],'Builds a base: squats, push-ups from the knees, rows with a towel round a door frame, and core.'),
 W('slegs','Legs and glutes, no equipment','Strength','None','Intermediate',45,15,3,60,['bulgarian-split-squat','single-leg-glute-bridge','cossack-squat','walking-lunge','single-legged-romanian-deadlifts','wall-sit','single-leg-standing-calf-raise','frog-pump'],'One-leg work makes bodyweight hard enough to build muscle. A chair for the split squats.'),
 W('spush','Push-ups and dips ladder','Strength','None','Advanced',40,20,3,90,['push-up','bench-dips','decline-push-up','archer-push-up','pike-push-up','diamond-push-ups','hollow-body-hold'],'Chest, shoulders and triceps with push-up variations from hard to harder, and a core hold to finish each round.'),
 W('sbar','Pull-up bar strength','Strength','Pull-up bar','Advanced',40,20,3,90,['pull-ups','push-up','chin-ups','parallel-bar-dips','hanging-knee-raises','bulgarian-split-squat','dead-hang'],'A bar for pull-ups and dips. Use foot-assisted pull-ups if full ones are not there yet.'),
 W('sbarb','Pull-up bar, beginner','Strength','Pull-up bar','Beginner',30,30,2,90,['foot-assisted-pull-up','incline-push-up','scapular-pull-up','bench-dips','dead-hang','dead-bug'],'Builds up to your first pull-up.'),
 W('db','Dumbbell strength circuit','Strength','Dumbbells','Intermediate',40,20,3,60,['dumbbell-goblet-squat','floor-press','dumbbell-single-arm-row','dumbbell-reverse-lunge','standing-dumbbell-overhead-press','dumbbell-stiff-leg-deadlift','dumbbell-curl','dumbbell-tricep-kickback'],'One pair of dumbbells. Pick a weight you can move well for the whole interval.'),
 W('dbbeg','Dumbbell basics','Strength','Dumbbells','Beginner',30,30,2,60,['dumbbell-goblet-squat','floor-press','dumbbell-stiff-leg-deadlift','standing-dumbbell-overhead-press','dumbbell-curl','dead-bug'],'Six key moves with light dumbbells and plenty of rest.'),
 W('skb','Kettlebell strength','Strength','Kettlebell','Intermediate',45,30,3,90,['kettlebell-goblet-squat','kettlebell-single-arm-row','kettlebell-floor-press','kettlebell-romanian-deadlift','single-arm-kettlebell-military-press-to-side','kettlebell-walking-lunges','kettlebell-suitcase-carry','kettlebell-halo'],'One kettlebell, slower and heavier than the HIIT version.'),
 W('gym','Gym machines circuit','Strength','Gym','Intermediate',45,20,3,90,['machine-leg-press','machine-chest-press','lat-pulldown','machine-lateral-raise','seated-leg-curl','cable-rope-pushdown','cable-rope-face-pulls','machine-crunch'],'Move from machine to machine. Set each one up before you start.'),
 W('ssusp','Suspension strength','Strength','Suspension','Intermediate',45,20,3,60,['suspension-squat','suspension-feet-elevated-push-up','suspension-inverted-row','suspension-lunge','suspension-standing-triceps-extension','suspension-biceps-curl','suspension-pike','suspension-side-plank'],'Straps only. Body angle sets the difficulty.'),
 // Core
 W('core','Core 15','Core','None','Intermediate',30,15,2,45,['crunches','dead-bug','bodyweight-russian-twist','reverse-crunch','elbow-side-plank','v-up','hollow-body-hold','front-plank-on-elbows'],'No equipment. Short and steady.'),
 W('cbas','Core basics','Core','None','Beginner',30,30,2,60,['dead-bug','bird-dog','front-plank-on-elbows','glute-bridge','elbow-side-plank','crunches'],'The core moves that protect the back: start here.'),
 W('cadv','Core, advanced','Core','None','Advanced',45,15,3,60,['v-up','hollow-body-hold','body-saw','bicycle-crunches','copenhagen-plank','rkc-plank','reverse-crunch','mountain-climber'],'Hard holds and full-range moves. A bench or chair for the Copenhagen plank.'),
 W('chang','Hanging core','Core','Pull-up bar','Advanced',30,30,3,60,['hanging-knee-raises','hollow-body-hold','hanging-leg-raise','elbow-side-plank','toes-to-bar','dead-bug'],'Hanging work alternating with floor core.'),
 // Mobility and recovery
 W('mob','Mobility and recovery','Mobility','None','Beginner',45,15,1,0,['cat-camel','worlds-greatest-stretch','90-90-hip-switches','open-book-rotation','half-kneeling-hip-flexor-rock','spiderman-stretch','adductor-groin-stretch','leg-swings-front-to-back','arm-circles-front-back','quadruped-thoracic-rotation'],'Easy movement for rest days or after a workout. Breathe slowly, no pain.'),
 W('mobw','Warm-up before training','Mobility','None','Beginner',30,0,1,0,['arm-circles-front-back','hip-circles','leg-swings-front-to-back','walking-knee-hugs','worlds-greatest-stretch','bodyweight-squat','jumping-jack','inchworm-placeholder'].filter(i=>i!=='inchworm-placeholder'),'Five minutes to get warm before any workout here.')
];
const fmt=s=>{s=Math.max(0,Math.ceil(s));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')};
const total=w=>10+w.rounds*(w.ex.length*w.work+(w.ex.length-1)*w.rest)+(w.rounds-1)*w.brk;

const FOCI=['Cardio','HIIT','Tabata','Strength','Core','Mobility'], LEVELS=['Beginner','Intermediate','Advanced'];
const EQS=['Dumbbells','Kettlebell','Bands','Suspension','Pull-up bar','Jump rope','Gym','Cardio machine'];
const LENS=[['u10','Under 10 min',0,600],['u20','10 to 20 min',600,1200],['mid','20 to 35 min',1200,2100],['long','Over 35 min',2100,1e9]];
const MINS=[5,10,15,20,30,45];
let flt=Object.assign({eq:'',focus:'',level:'',len:''},read('muscle-program-guided-filter',{}));
let root=null, view='list', cur=null, opts=Object.assign({beeps:true,voice:true},read(KO,{})), q='', draft=null;
let run=null, timer=null, lock=null, ac=null, demo=null, demoClip='', d3=null;

function el(){ if(root) return root;
  root=document.createElement('div'); root.id='gw'; root.hidden=true; root.setAttribute('role','dialog'); root.setAttribute('aria-modal','true'); root.setAttribute('aria-label','Guided workouts');
  document.body.appendChild(root);
  root.addEventListener('click',onClick); root.addEventListener('input',onInput);
  return root; }
function open(){ el().hidden=false; document.documentElement.classList.add('gwopen'); view='list'; paint(); }
function close(){ stop(); el().hidden=true; document.documentElement.classList.remove('gwopen'); try{ if(window.MPHeart) window.MPHeart.reload(); if(window.MP) window.MP.rerender(); }catch(e){} }

/* ---------- screens ---------- */
function customs(){ const c=read(KC,[]); return Array.isArray(c)?c.filter(w=>w&&Array.isArray(w.ex)&&w.ex.length&&w.ex.every(i=>NAME[i])):[] }
function paint(){
  if(view==='run') return;
  const r=el();
  if(view==='list'){
    const log=window.MPHeart?window.MPHeart.recent(30).filter(e=>e.src==='guided').slice(0,5):[];
    const all=PRESETS.concat(customs()), L=LENS.find(x=>x[0]===flt.len);
    const list=all.filter(w=>(!flt.eq||(flt.eq==='none'?w.equip==='None':flt.eq==='any'?w.equip!=='None':w.equip===flt.eq))&&(!flt.focus||w.focus===flt.focus)&&(!flt.level||w.level===flt.level)&&(!L||(total(w)>=L[2]&&total(w)<L[3])));
    const ch=(k,v,t)=>'<button type="button" class="gwchip" data-f="'+k+'" data-v="'+esc(v)+'" aria-pressed="'+(flt[k]===v)+'">'+esc(t)+'</button>';
    r.innerHTML=head('Guided workouts')+'<div class="gwbody"><p class="note">Station workouts like an F45 class: each exercise runs for a set time, then a short rest, round after round. A countdown in minutes and seconds, a 3D figure for each move, beeps in the last 5 seconds and a voice that says what comes next.</p>'+
      '<details class="gwtips"><summary>Which ones for VO2 max and cholesterol?</summary><p><b>VO2 max:</b> hard intervals raise it fastest. Do one 4x4 or Tabata session a week, or two if you recover well. "Hard" means you can only say a few words.</p><p><b>Cholesterol and heart health:</b> regular steady cardio helps most, mainly by raising HDL and lowering triglycerides. Aim for at least 150 minutes a week of the Steady cardio sessions, plus two strength sessions.</p><p>If you have a heart condition, high blood pressure or chest pain when you exert yourself, check with your doctor before hard intervals.</p></details>'+
      '<div class="gwf" role="group" aria-label="Equipment">'+ch('eq','','All')+ch('eq','none','No equipment')+ch('eq','any','Any equipment')+EQS.map(e=>ch('eq',e,e)).join('')+'</div>'+
      '<div class="gwf" role="group" aria-label="Type">'+ch('focus','','All types')+FOCI.map(f=>ch('focus',f,f==='Cardio'?'Cardio and VO2 max':f)).join('')+'</div>'+
      '<div class="gwf" role="group" aria-label="Difficulty">'+ch('level','','All levels')+LEVELS.map(l=>ch('level',l,l)).join('')+'</div>'+
      '<div class="gwf" role="group" aria-label="Length">'+ch('len','','Any length')+LENS.map(x=>ch('len',x[0],x[1])).join('')+'</div>'+
      '<p class="gwcount">'+(list.length?list.length+' workout'+(list.length>1?'s':''):'No workouts match. Clear a filter.')+'</p>'+
      list.map(w=>'<button type="button" class="gwcard" data-w="'+esc(w.id)+'"><b>'+esc(w.name)+'</b><span>'+Math.round(total(w)/60)+' min, '+(w.focus?esc(w.focus==='Cardio'?'cardio':w.focus)+', ':'')+esc((w.level||'your level').toLowerCase())+'</span><em>'+(w.equip==='None'||!w.equip?'No equipment':esc(w.equip))+'</em><small>'+esc(w.note||'Your own workout')+'</small></button>').join('')+
      '<button type="button" class="btn pri wide" data-new>Build your own</button>'+
      (log.length?'<h3>Recent</h3><ul class="gwlog">'+log.map(l=>'<li>'+esc(l.d)+': '+esc(l.name)+', '+l.mins+' min'+(l.full?'':' (stopped early)')+'</li>').join('')+'</ul><p class="note">Saved to History and your account.</p>':'')+'</div>';
  } else if(view==='setup'){
    const w=cur;
    r.innerHTML=head(w.name,true)+'<div class="gwbody"><p class="note">'+esc(w.note||'')+'</p>'+
      (w.level?'<div class="gwf" role="group" aria-label="Difficulty">'+LEVELS.map(l=>'<button type="button" class="gwchip" data-lv="'+l+'" aria-pressed="'+((w.atLevel||w.level)===l)+'">'+l+'</button>').join('')+'</div>':'')+
      '<div class="gwset">'+step('work','Work',w.work,'s')+step('rest','Rest',w.rest,'s')+step('rounds','Rounds',w.rounds,'')+step('brk','Break between rounds',w.brk,'s')+'</div>'+
      '<p class="gwtot">Total time: <b>'+fmt(total(w))+'</b> (includes a 10 second start)</p>'+
      '<p class="gwlab2">Short on time? Fit it to</p><div class="gwf" role="group" aria-label="Fit to a length">'+MINS.map(m=>'<button type="button" class="gwchip" data-fit="'+m+'" aria-pressed="'+(Math.abs(total(w)-m*60)<45)+'">'+m+' min</button>').join('')+'</div>'+
      '<div class="gwtog"><label><input type="checkbox" data-opt="beeps"'+(opts.beeps?' checked':'')+'> Beeps</label><label><input type="checkbox" data-opt="voice"'+(opts.voice?' checked':'')+'> Voice</label></div>'+
      (w.ex.some(i=>FCSET.has(i))?'<label class="gwcam"><input type="checkbox" data-opt="cam"'+(opts.cam?' checked':'')+'> Count my reps with the camera <small>Form check watches you and counts '+w.ex.filter(i=>FCSET.has(i)).length+' of the '+w.ex.length+' exercises. Stand the phone so your whole body is in view.</small></label>':'')+
      '<p class="gwtot">'+(w.equip==='None'?'No equipment needed.':'Needs: '+esc(w.equip)+'.')+(w.recov?' Breaks are easy recovery: keep moving gently.':'')+'</p>'+
      '<ol class="gwlist">'+w.ex.map(i=>'<li>'+esc(nm(i))+'</li>').join('')+'</ol>'+
      '<p class="note">On iPhone, turn the ring switch off silent mode to hear the beeps. The screen stays on during the workout.</p>'+
      (w.custom?'<button type="button" class="btn quiet" data-edit>Edit exercises</button> <button type="button" class="btn quiet" data-del>Delete this workout</button>':'')+
      '</div><div class="gwfoot"><button type="button" class="btn pri wide big" data-start>Start</button></div>';
  } else if(view==='build'){
    const d=draft, qs=q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const hits=qs.length?T3.filter(t=>qs.every(x=>(t[1]+' '+t[2]+' '+t[3]).toLowerCase().includes(x))).slice(0,30):[];
    r.innerHTML=head('Build your own',true)+'<div class="gwbody"><label class="gwlab">Name<input id="gwname" value="'+esc(d.name)+'" maxlength="40"></label>'+
      '<h3>Exercises, in order ('+d.ex.length+')</h3>'+(d.ex.length?'<ol class="gwlist ed">'+d.ex.map((i,n)=>'<li><span>'+esc(nm(i))+'</span><button type="button" class="btn quiet sm" data-up="'+n+'" aria-label="Move up">↑</button><button type="button" class="btn quiet sm" data-rm="'+n+'" aria-label="Remove">✕</button></li>').join('')+'</ol>':'<p class="note">Add at least two exercises.</p>')+
      '<label class="gwlab">Add from the 680<input id="gwq" type="search" value="'+esc(q)+'" placeholder="Search: squat, row, plank"></label><div id="gwhits">'+hitsHtml(hits,qs)+'</div></div>'+
      '<div class="gwfoot"><button type="button" class="btn pri wide big" data-save'+(d.ex.length<2?' disabled':'')+'>Save workout</button></div>';
  } else if(view==='done'){
    const s=run.summary;
    r.innerHTML=head('Well done',false,true)+'<div class="gwbody"><p class="gwbig">'+fmt(s.secs)+'</p><p class="gwtot">'+esc(s.name)+': '+s.work+' work intervals'+(s.full?'.':', stopped early.')+(s.reps?' The camera counted '+s.reps+' reps.':'')+'</p><button type="button" class="btn pri wide big" data-home>Back to the log</button><p></p><button type="button" class="btn wide" data-again>More guided workouts</button></div>';
  }
}
function hitsHtml(hits,qs){ return qs.length?(hits.length?hits.map(t=>'<button type="button" class="gwhit" data-add="'+esc(t[0])+'"><span>'+esc(t[1])+'</span><small>'+esc(t[2])+'</small></button>').join(''):'<p class="note">No match. Try a shorter word.</p>'):'' }
function head(t,back,noclose){ return '<div class="gwhead">'+(back?'<button type="button" class="btn quiet" data-back>‹ Back</button>':'<span></span>')+'<h2>'+esc(t)+'</h2>'+(noclose?'<span></span>':'<button type="button" class="btn quiet" data-close>Close</button>')+'</div>' }
function step(k,l,v,u){ return '<div class="gwstep"><span>'+l+'</span><div><button type="button" class="btn" data-dec="'+k+'" aria-label="Less '+l+'">−</button><b>'+v+(u?' '+u:'')+'</b><button type="button" class="btn" data-inc="'+k+'" aria-label="More '+l+'">+</button></div></div>' }
const LIM={work:[10,900,5],rest:[0,120,5],rounds:[1,15,1],brk:[0,300,15]};
/* Fit a workout to about m minutes by changing rounds, or the interval length when one round is already too long. */
function fitTime(w,m){ const target=m*60-10, n=w.ex.length, r={work:w.work,rest:w.rest,rounds:w.rounds,brk:w.brk};
  if(n===1&&w.work>=300&&!w.recov){ r.work=Math.max(60,Math.round(target/w.rounds/30)*30); return pick(r); }
  const len=n*w.work+(n-1)*w.rest;
  r.rounds=Math.max(1,Math.round((target+w.brk)/(len+w.brk)));
  if(r.rounds===1&&len>target*1.1) r.work=Math.max(15,Math.floor((target-(n-1)*w.rest)/n/5)*5);
  return pick(r); }
/* Difficulty: each level step changes the timing from the workout's own level. */
function levelize(w,to){ const n=LEVELS.indexOf(to)-LEVELS.indexOf(w.level||'Intermediate'), r={work:w.work,rest:w.rest,rounds:w.rounds,brk:w.brk};
  if(w.focus==='Tabata'){ r.rounds=Math.max(2,w.rounds+n); }
  else if(w.work>=180||w.recov){ r.rounds=Math.max(1,w.rounds+n*(w.rounds>=8?2:1)); if(w.recov&&w.work<180) r.brk=Math.max(15,w.brk-n*15); }
  else { r.work=Math.max(15,Math.min(90,w.work+n*10)); if(w.rest>0) r.rest=Math.max(10,Math.min(60,w.rest-n*5)); r.rounds=Math.max(1,w.rounds+(n>0?1:n<0?-1:0)); }
  return pick(r); }

function onInput(e){
  if(e.target.id==='gwq'){ q=e.target.value; const qs=q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    document.getElementById('gwhits').innerHTML=hitsHtml(qs.length?T3.filter(t=>qs.every(x=>(t[1]+' '+t[2]+' '+t[3]).toLowerCase().includes(x))).slice(0,30):[],qs); }
  if(e.target.id==='gwname' && draft) draft.name=e.target.value;
  if(e.target.dataset && e.target.dataset.opt){ opts[e.target.dataset.opt]=e.target.checked; write(KO,opts); }
}
function onClick(e){
  const b=e.target.closest('button'); if(!b) return; const d=b.dataset;
  if('close' in d){ close(); return; }
  if('back' in d){ if(view==='build'&&draft&&draft.from){cur=draft.from;view='setup'} else view='list'; paint(); return; }
  if(d.w){ const w=PRESETS.concat(customs()).find(x=>x.id===d.w); if(!w) return; const saved=read('muscle-program-guided-set-'+w.id,{});
    cur=Object.assign({},w,{ex:w.ex.slice()},pick(saved)); view='setup'; paint(); return; }
  if(d.f!==undefined){ flt[d.f]=flt[d.f]===d.v?'':d.v; write('muscle-program-guided-filter',flt); paint(); return; }
  if(d.lv){ const base=PRESETS.find(x=>x.id===cur.id)||cur; Object.assign(cur,levelize(base,d.lv)); cur.atLevel=d.lv; write('muscle-program-guided-set-'+cur.id,pick(cur)); paint(); return; }
  if(d.fit){ Object.assign(cur,fitTime(cur,+d.fit)); write('muscle-program-guided-set-'+cur.id,pick(cur)); paint(); return; }
  if(d.dec||d.inc){ const k=d.dec||d.inc,[lo,hi,st0]=LIM[k], st=(k==='work'||k==='brk')&&cur[k]>=(d.inc?120:150)?30:st0; cur[k]=Math.min(hi,Math.max(lo,cur[k]+(d.inc?st:-st)));
    write('muscle-program-guided-set-'+cur.id,pick(cur)); paint(); return; }
  if('start' in d){ start(); return; }
  if('new' in d){ draft={name:'My workout',ex:[],from:null}; q=''; view='build'; paint(); return; }
  if('edit' in d){ draft={name:cur.name,ex:cur.ex.slice(),from:cur,id:cur.id}; q=''; view='build'; paint(); return; }
  if('del' in d){ write(KC,customs().filter(w=>w.id!==cur.id)); view='list'; paint(); return; }
  if(d.add){ draft.ex.push(d.add); const keep=q; paint(); const i=document.getElementById('gwq'); if(i){i.value=keep;} return; }
  if(d.rm){ draft.ex.splice(+d.rm,1); paint(); return; }
  if(d.up){ const n=+d.up; if(n>0){ [draft.ex[n-1],draft.ex[n]]=[draft.ex[n],draft.ex[n-1]]; } paint(); return; }
  if('save' in d){ if(draft.ex.length<2) return; const list=customs(); const id=draft.id||('c'+Date.now());
    const w={id,custom:true,name:(draft.name||'My workout').trim().slice(0,40)||'My workout',note:'Your own workout',work:40,rest:20,rounds:3,brk:60,ex:draft.ex.slice()};
    const i=list.findIndex(x=>x.id===id); if(i>=0){ Object.assign(w,pick(list[i])); list[i]=w; } else list.push(w);
    write(KC,list); cur=Object.assign({},w,pick(read('muscle-program-guided-set-'+id,{}))); view='setup'; paint(); return; }
  if('again' in d){ view='list'; paint(); return; }
  if('home' in d){ close(); if(window.MP) window.MP.rerender(); return; }
  if('pause' in d){ pauseToggle(); return; }
  if('skip' in d){ jump(+1); return; }
  if('prev' in d){ jump(-1); return; }
  if('end' in d){ finish(false); return; }
}
function pick(o){ const r={}; for(const k of ['work','rest','rounds','brk']) if(Number.isFinite(o[k])) r[k]=Math.min(LIM[k][1],Math.max(LIM[k][0],o[k])); return r; }

/* ---------- the workout itself ---------- */
function plan(w){
  const P=[{t:'ready',s:10,i:0,r:1}];
  for(let r=1;r<=w.rounds;r++){
    w.ex.forEach((id,i)=>{
      P.push({t:'work',s:w.work,i,r});
      const last=i===w.ex.length-1;
      if(!last && w.rest>0) P.push({t:'rest',s:w.rest,i:i+1,r});
      if(last && r<w.rounds && w.brk>0) P.push({t:'break',s:w.brk,i:0,r:r+1});
    });
  }
  return P;
}
function start(){
  unlockSound();
  run={w:cur,P:plan(cur),k:0,end:0,left:0,paused:false,lastSec:null,began:Date.now(),works:0,reps:0,cur:0,cam:!!opts.cam&&cur.ex.some(i=>FCSET.has(i))};
  view='run'; layoutRun(); if(run.cam) camOpen(); enter(0);
  timer=setInterval(tick,100);
  wake(); document.addEventListener('visibilitychange',onVis);
}
function layoutRun(){
  el().innerHTML='<div class="gwrun"><div class="gwtop"><span class="gwph" id="gwph"></span><span id="gwpos"></span><button type="button" class="btn quiet" data-end>End</button></div>'+
   '<div class="gwdemo" id="gwdemo"></div><div class="gwcamf" id="gwcamf" hidden></div>'+
   '<div class="gwmid"><p class="gwex" id="gwex"></p><p class="gwreps" id="gwreps" hidden></p><p class="gwclock" id="gwclock" aria-live="off"></p><div class="gwbar"><i id="gwbar"></i></div><p class="gwnext" id="gwnext"></p></div>'+
   '<div class="gwctl"><button type="button" class="btn" data-prev>Back</button><button type="button" class="btn pri" data-pause id="gwpause">Pause</button><button type="button" class="btn" data-skip>Skip</button></div>'+
   '<p class="gwleft" id="gwleft"></p></div>';
}
function enter(k){
  const r=run; r.k=k; const p=r.P[k]; if(!p){ finish(true); return; }
  r.end=Date.now()+p.s*1000; r.lastSec=null; r.paused=false;
  const w=r.w, id=w.ex[p.i], ph=document.getElementById('gwph');
  el().querySelector('.gwrun').dataset.ph=p.t;
  ph.textContent={ready:'Get ready',work:'Work',rest:'Rest',break:w.recov?'Easy recovery':'Round break'}[p.t];
  document.getElementById('gwpos').textContent='Exercise '+(p.i+1)+' of '+w.ex.length+', round '+p.r+' of '+w.rounds;
  document.getElementById('gwex').textContent=(p.t==='work'?'':'Next: ')+nm(id);
  const nx=r.P.slice(k+1).find(x=>x.t==='work');
  document.getElementById('gwnext').textContent=p.t==='work'?(nx?'Then: '+nm(w.ex[nx.i]):'Last one, finish strong'):'';
  document.getElementById('gwpause').textContent='Pause';
  showDemo(id);
  if(nx) prefetch(w.ex[nx.i]);
  if(r.cam) camPhase(p,id);
  if(p.t==='work'){ r.works++; beep(1320,.45); say(nm(id)+'. Go!'); }
  else if(p.t==='rest'){ beep(660,.35); say('Rest. Next: '+nm(id)); }
  else if(p.t==='break'){ beep(660,.35); say(w.recov?'Easy recovery. Keep moving gently. Next: '+nm(id):'Round '+(p.r-1)+' done. Take a breather. Next round starts with '+nm(id)); }
  else say('Get ready. First up: '+nm(id));
  draw();
}
function tick(){
  const r=run; if(!r||r.paused) return;
  while(Date.now()>=r.end){ const over=Date.now()-r.end; enter(r.k+1); if(!run||view!=='run') return; r.end-=over; if(over<1500) break; }
  draw();
}
function draw(){
  const r=run, p=r.P[r.k]; const left=r.paused?r.left:(r.end-Date.now())/1000;
  const sec=Math.ceil(left);
  document.getElementById('gwclock').textContent=fmt(left);
  document.getElementById('gwbar').style.width=Math.max(0,Math.min(100,100*(1-left/p.s)))+'%';
  let rest=Math.max(0,left); for(const x of r.P.slice(r.k+1)) rest+=x.s;
  document.getElementById('gwleft').textContent='Time left in the workout: '+fmt(rest);
  if(!r.paused && sec!==r.lastSec){ r.lastSec=sec; if(sec>=1&&sec<=5) beep(sec===1?1100:880,.12); if(p.t==='work'&&p.s>=30&&p.s<180&&sec===Math.ceil(p.s/2)) say('Halfway'); if(p.s>=120&&sec%60===0&&sec>0&&sec<p.s) say(sec/60+(sec===60?' minute':' minutes')+' left'); }
}
function pauseToggle(){
  const r=run; if(!r) return;
  if(r.paused){ if(r.cam){ const p=r.P[r.k]; camSend({type:'fc:hold',hold:!(p&&p.t==='work'&&FCSET.has(r.w.ex[p.i]))}); } r.end=Date.now()+r.left*1000; r.paused=false; document.getElementById('gwpause').textContent='Pause'; demoPlay(true); say('Go'); }
  else { if(r.cam) camSend({type:'fc:hold',hold:true}); r.left=Math.max(0,(r.end-Date.now())/1000); r.paused=true; document.getElementById('gwpause').textContent='Resume'; demoPlay(false); stopVoice(); }
  draw();
}
function jump(dir){
  const r=run; if(!r) return; let k=r.k+dir;
  if(dir<0){ while(k>0 && r.P[k].t!=='work') k--; if(r.P[r.k].t==='work' && Date.now()-(r.end-r.P[r.k].s*1000)>3000) k=r.k; }
  if(k<0) k=0; stopVoice(); enter(k); if(k>=r.P.length) return;
}
function finish(full){
  if(!run) return; const r=run, secs=(Date.now()-r.began)/1000;
  stop();
  if(r.works>0&&window.MPHeart){ try{ window.MPHeart.addGuided({name:r.w.name,mins:secs/60,focus:r.w.focus,level:r.w.atLevel||r.w.level,recov:r.w.recov,full,reps:r.reps||0}); }catch(e){} }
  run={summary:{name:r.w.name,secs,work:r.works,full,reps:r.reps}};
  if(full){ beep(1320,.6); say('Workout complete. Great work!'); }
  view='done'; paint();
}
function stop(){
  camClose();
  clearInterval(timer); timer=null; stopVoice();
  if(demo){ try{demo.dispose()}catch(e){} demo=null; demoClip=''; }
  if(lock){ try{lock.release()}catch(e){} lock=null; }
  document.removeEventListener('visibilitychange',onVis);
}
function onVis(){ if(document.visibilityState==='visible'&&run&&timer){ wake(); tick(); } }
function wake(){ if(navigator.wakeLock) navigator.wakeLock.request('screen').then(l=>{lock=l}).catch(()=>{}); }

/* ---------- camera rep counting (Form check in a frame) ---------- */
let camF=null, camState='', camPending=null;
function camOpen(){
  const box=document.getElementById('gwcamf'); if(!box) return;
  camF=document.createElement('iframe'); camF.src=FC_URL; camF.allow='camera; autoplay'; camF.title='Form check camera';
  box.appendChild(camF); camState='loading';
  const hello=setInterval(()=>{ if(camState!=='loading'||!camF){clearInterval(hello);return} try{camF.contentWindow.postMessage({type:'fc:hello'},FC_ORIGIN)}catch(e){} },500);
}
function camSend(m){ if(camF&&camF.contentWindow) try{camF.contentWindow.postMessage(m,FC_ORIGIN)}catch(e){} }
function camPhase(p,id){
  if(!run||!run.cam) return;
  const counts=FCSET.has(id), box=document.getElementById('gwcamf'), demo=document.getElementById('gwdemo'), rp=document.getElementById('gwreps');
  const live=p.t==='work'&&counts;
  if(p.t==='work') run.cur=0;
  if(box) box.hidden=!live; if(demo) demo.hidden=live;
  if(rp){ rp.hidden=!live; rp.textContent=live?(camState==='ready'?'0 reps':'Starting the camera…'):''; }
  const m=counts?{type:'fc:ex',clip:id,hold:p.t!=='work'}:{type:'fc:hold',hold:true};
  if(camState==='ready') camSend(m); else camPending={first:counts?id:null,m};
}
function camClose(){ if(camF){ camSend({type:'fc:stop'}); const f=camF; camF=null; setTimeout(()=>f.remove(),300); } camState=''; camPending=null; }
window.addEventListener('message',e=>{
  if(e.origin!==FC_ORIGIN||!camF||e.source!==camF.contentWindow) return; const m=e.data; if(!m||typeof m.type!=='string') return;
  if(m.type==='fc:loaded'&&camState==='loading'){ camState='starting'; const first=(camPending&&camPending.first)||(run&&run.w&&run.w.ex.find(i=>FCSET.has(i))); camSend({type:'fc:start',clip:first}); }
  else if(m.type==='fc:ready'){ camState='ready'; if(camPending){ camSend(camPending.m); camPending=null; } const rp=document.getElementById('gwreps'); if(rp&&!rp.hidden) rp.textContent='0 reps'; }
  else if(m.type==='fc:error'){ camState='off'; const rp=document.getElementById('gwreps'); if(rp){ rp.hidden=false; rp.textContent='Camera off: '+String(m.text||'').slice(0,120); } const box=document.getElementById('gwcamf'); if(box) box.hidden=true; const d=document.getElementById('gwdemo'); if(d) d.hidden=false; if(run) run.cam=false; }
  else if(m.type==='fc:rep'&&run&&run.P&&run.P[run.k]&&run.P[run.k].t==='work'){ const n=Math.max(0,Math.min(999,+m.reps||0)); run.reps+=Math.max(0,n-run.cur); run.cur=n;
    const rp=document.getElementById('gwreps'); if(rp) rp.textContent=n+(n===1?' rep':' reps')+(m.good?'':', check your form'); if(m.good) beep(1500,.05); }
});

/* ---------- 3D demo ---------- */
async function showDemo(id){
  if(id===demoClip) return; demoClip=id;
  const host=document.getElementById('gwdemo'); if(!host) return;
  try{ d3=d3||await import(D3SRC); }catch(e){ host.innerHTML='<p class="note">The 3D demo couldn\'t load. The timer still works.</p>'; return; }
  if(demoClip!==id||view!=='run') return;
  if(demo){ try{demo.dispose()}catch(e){} }
  let sex='male'; try{ sex=localStorage.getItem('muscle-program-3dbody')==='female'?'female':'male' }catch(e){}
  demo=d3.mountDemo(host,id,{sex});
}
function demoPlay(on){ const b=document.querySelector('#gwdemo [data-play]'); if(b&&((b.textContent==='Pause')===!on)) b.click(); }
function prefetch(id){ let sex='male'; try{ sex=localStorage.getItem('muscle-program-3dbody')==='female'?'female':'male' }catch(e){}
  try{ fetch(new URL('../3d/clips/'+id+'-'+sex+'.bin',D3SRC).href).catch(()=>{}) }catch(e){} }

/* ---------- sound ---------- */
function unlockSound(){
  try{ if(navigator.audioSession) navigator.audioSession.type='playback'; }catch(e){}
  try{ const C=window.AudioContext||window.webkitAudioContext; if(C&&!ac) ac=new C(); if(ac&&ac.state==='suspended') ac.resume(); beep(1,.01); }catch(e){}
  try{ if(opts.voice&&'speechSynthesis' in window){ const u=new SpeechSynthesisUtterance(' '); u.volume=0; speechSynthesis.speak(u); } }catch(e){}
}
function beep(f,d){
  if(!opts.beeps||!ac) return;
  try{ if(ac.state==='suspended') ac.resume(); const o=ac.createOscillator(), g=ac.createGain(), t=ac.currentTime;
    o.type='sine'; o.frequency.value=f; g.gain.setValueAtTime(0.0001,t); g.gain.exponentialRampToValueAtTime(0.6,t+0.01); g.gain.exponentialRampToValueAtTime(0.0001,t+d);
    o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t+d+0.02); }catch(e){}
}
function say(t){
  if(!opts.voice||!('speechSynthesis' in window)) return;
  try{ speechSynthesis.cancel(); const u=new SpeechSynthesisUtterance(t); u.lang='en-GB'; u.rate=1.02; speechSynthesis.speak(u); }catch(e){}
}
function stopVoice(){ try{ if('speechSynthesis' in window) speechSynthesis.cancel(); }catch(e){} }

document.addEventListener('click',e=>{ const b=e.target.closest&&e.target.closest('[data-guided]'); if(b){ e.preventDefault(); e.stopPropagation(); open(); } },true);
window.addEventListener('pagehide',()=>{ if(run&&timer) stop(); });
function openWorkout(id){ open(); const w=PRESETS.concat(customs()).find(x=>x.id===id); if(!w) return; cur=Object.assign({},w,{ex:w.ex.slice()},pick(read('muscle-program-guided-set-'+w.id,{}))); view='setup'; paint(); }
window.GuidedWorkouts={open,close,openWorkout};
})();
