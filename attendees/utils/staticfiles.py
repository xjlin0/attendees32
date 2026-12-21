from whitenoise.storage import CompressedManifestStaticFilesStorage


class NoSourceMapCompressedManifestStaticFilesStorage(
    CompressedManifestStaticFilesStorage
):
    """
    Production staticfiles storage that skips sourceMappingURL rewriting so
    *.map files can be excluded from collectstatic without breaking manifest hashing.
    """

    patterns = (
        (
            "*.css",
            (
                r"""(?P<matched>url\(['"]{0,1}\s*(?P<url>.*?)["']{0,1}\))""",
                (
                    r"""(?P<matched>@import\s*["']\s*(?P<url>.*?)["'])""",
                    """@import url("%(url)s")""",
                ),
            ),
        ),
    )
