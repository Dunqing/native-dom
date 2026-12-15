function ladder(nodeName) {
	switch (nodeName) {
		case "DIV": return 1;
		case "SPAN": return 2;
		case "P": return 3;
		case "BR": return 4;
		case "H1":
		case "H2":
		case "H3":
		case "H4":
		case "H5":
		case "H6": return 5;
		case "HEAD": return 6;
		case "HR": return 7;
		case "DL": return 8;
		case "MENU": return 9;
		case "DIR": return 10;
		case "FONT": return 11;
		case "FRAME": return 12;
		case "FRAMESET": return 13;
		case "MARQUEE": return 14;
		case "PICTURE": return 15;
		case "PRE":
		case "LISTING":
		case "XMP": return 16;
		case "A": return 17;
		case "AREA": return 18;
		case "AUDIO": return 19;
		case "BASE": return 20;
		case "BLOCKQUOTE":
		case "Q": return 21;
		case "BUTTON": return 22;
		case "CANVAS": return 23;
		case "CAPTION": return 24;
		case "COL":
		case "COLGROUP": return 25;
		case "DATA": return 26;
		case "DATALIST": return 27;
		case "DETAILS": return 28;
		case "DEL":
		case "INS": return 29;
		case "DIALOG": return 30;
		case "EMBED": return 31;
		case "FIELDSET": return 32;
		case "FORM": return 33;
		case "HTML": return 34;
		case "BODY": return 35;
		case "IMG": return 36;
		case "IFRAME": return 37;
		case "INPUT": return 38;
		case "LABEL": return 39;
		case "LEGEND": return 40;
		case "LI": return 41;
		case "LINK": return 42;
		case "MAP": return 43;
		case "META": return 44;
		case "METER": return 45;
		case "OBJECT": return 46;
		case "OL": return 47;
		case "OPTGROUP": return 48;
		case "OPTION": return 49;
		case "OUTPUT": return 50;
		case "PARAM": return 51;
		case "PROGRESS": return 52;
		case "SCRIPT": return 53;
		case "SELECT": return 54;
		case "SLOT": return 55;
		case "SOURCE": return 56;
		case "STYLE": return 57;
		case "TABLE": return 58;
		case "TBODY":
		case "TFOOT":
		case "THEAD": return 59;
		case "TD":
		case "TH": return 60;
		case "TEMPLATE": return 61;
		case "TIME": return 62;
		case "TITLE": return 63;
		case "TRACK": return 64;
		case "TR": return 65;
		case "TEXTAREA": return 66;
		case "UL": return 67;
		case "VIDEO": return 68;
		default: {
			if (!nodeName.includes("-")) return isKnownHTMLElementName(nodeName) ? new HTMLElement(document, id, nodeName) : new HTMLUnknownElement(document, id, nodeName);
			const element = new HTMLElement(document, id, nodeName);
			markCustomElementCandidateSubtree(element);
			return element;
		}
	}
}
