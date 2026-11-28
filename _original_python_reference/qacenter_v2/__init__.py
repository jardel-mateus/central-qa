from .routes import qa_center_bp


def init_app(app):
    if 'qacenter_v2' not in app.blueprints:
        app.register_blueprint(qa_center_bp)
