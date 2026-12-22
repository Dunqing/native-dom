cd /home/user/data/pw
/home/user/data/run.sh head pw.txt pw.head &
NO_AVOID=1 /home/user/data/run.sh head pw.txt pw.noavoid &
NO_MINKW=1 /home/user/data/run.sh head pw.txt pw.nominkw &
NO_WIDTHKW=1 /home/user/data/run.sh head pw.txt pw.nowidthkw & wait
NO_TABLE=1 /home/user/data/run.sh head pw.txt pw.notable &
NO_NATURAL=1 /home/user/data/run.sh head pw.txt pw.nonatural &
NO_AVOID=1 NO_MINKW=1 NO_WIDTHKW=1 NO_TABLE=1 NO_NATURAL=1 /home/user/data/run.sh head pw.txt pw.none & wait
for s in noavoid nominkw nowidthkw notable nonatural none; do python3 /home/user/data/cmp.py pw $s main | sed 's/.*partly/partly/;s/^/'$s' /'; done
python3 /home/user/data/cmp.py pw head main
