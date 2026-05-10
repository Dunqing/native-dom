export class Window {
  readonly document: Document;

  constructor() {
    this.document = new Document(this);
  }
}

export class Document {
  readonly defaultView: Window;

  constructor(defaultView: Window) {
    this.defaultView = defaultView;
  }
}

